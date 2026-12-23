"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button, Dropdown } from "react-bootstrap";
import { LayoutDashboard, RotateCcw } from "lucide-react";
import OverflowMenu from "@/components/ui/OverflowMenu";
import type { Layout } from "react-grid-layout";
import DashboardBoard, { useNarrow } from "./DashboardBoard";
import type DashboardGrid from "./DashboardGrid";
import { showToast } from "@/lib/toast";
import {
  addWidget,
  availableWidgets,
  moveWidget,
  reconcileLayout,
  removeWidget,
  type DashboardLayout,
  type WidgetId,
} from "@/lib/dashboard/widgets";

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * A save that may still be in flight after the component unmounted.
 *
 * Module scope on purpose: navigating away flushes a debounced save, and the
 * next mount needs to wait for it before asking the server what the layout is,
 * or it can read the value the flush is in the middle of replacing.
 */
let inFlightSave: Promise<unknown> | null = null;

/**
 * The configurable /plan board: DashboardBoard to look at, and DashboardGrid
 * while someone is arranging it.
 *
 * The grid is react-grid-layout, which measures the page and has a library's
 * worth of code to drag boxes about. Arranging a board is something done once
 * in a while at a desk, so that is when it loads: a phone never downloads it,
 * and an ordinary visit draws the widgets once instead of drawing them and
 * then swapping in a draggable copy.
 *
 * The board's shape is only ever changed by the user, and every change is
 * persisted to /api/dashboard/layout, which derives the owner from the
 * session. Nothing here sends a user id.
 */
export default function PlanDashboard({
  initialLayout,
}: {
  /**
   * The reconciled layout from the server render, so the first paint is
   * already the user's own board — no fetch, no spinner, no rearrangement
   * once it arrives.
   */
  initialLayout: DashboardLayout;
}) {
  const [layout, setLayout] = useState<DashboardLayout>(initialLayout);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const narrow = useNarrow();

  // --- Edit layout ---------------------------------------------------------
  // The grid arrives when it is asked for. The board stays up meanwhile, and
  // stays usable if it can't be fetched.
  const [Grid, setGrid] = useState<typeof DashboardGrid | null>(null);
  const [editing, setEditing] = useState(false);
  // The board as it was when editing began, until something is changed. The
  // grid closes up gaps as it opens (one left by a hidden widget, say), and
  // looking at the editor and pressing Done should not count as arranging.
  const untouched = useRef<DashboardLayout | null>(null);
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  });
  const startEditing = useCallback(async () => {
    try {
      const loaded = await import("./DashboardGrid");
      untouched.current = layoutRef.current;
      setGrid(() => loaded.default);
      setEditing(true);
    } catch {
      showToast("error", "Couldn't open the layout editor. Check your connection and try again.");
    }
  }, []);

  const stopEditing = useCallback(() => {
    if (untouched.current) setLayout(untouched.current);
    untouched.current = null;
    setEditing(false);
  }, []);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<DashboardLayout | null>(null);

  /**
   * Re-read the layout from the API once on mount.
   *
   * `initialLayout` comes from the server component, and Next.js can serve a
   * cached RSC payload when you navigate back to /plan — so a layout you
   * resized moments ago could come back at its old size even though the write
   * succeeded. The database is the authority, so ask it directly.
   *
   * Awaiting `inFlightSave` first matters: leaving the page flushes a
   * debounced save, and without waiting this GET can overtake that PUT and
   * read the value it is replacing — which would then look exactly like the
   * bug it is meant to fix.
   */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (inFlightSave) await inFlightSave;
        const res = await fetch("/api/dashboard/layout", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.layout) return;
        const authoritative = reconcileLayout(data.layout);
        setLayout((prev) =>
          sameGeometry(prev, authoritative) ? prev : authoritative
        );
      } catch {
        // Offline or a transient failure: the server-rendered layout stands.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const flush = useCallback(async () => {
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    setSaveState("saving");
    let settle: () => void = () => {};
    inFlightSave = new Promise<void>((res) => {
      settle = res;
    });
    try {
      const res = await fetch("/api/dashboard/layout", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // No userId. The endpoint takes the owner from the session and
        // ignores anything else, so there is nothing useful to send.
        body: JSON.stringify({ items: next.items, hidden: next.hidden }),
        // Lets the request outlive the page when this fires from pagehide
        // (tab closed, browser navigated away) rather than being aborted.
        keepalive: true,
      });
      setSaveState(res.ok ? "saved" : "error");
    } catch {
      setSaveState("error");
    } finally {
      settle();
      inFlightSave = null;
    }
  }, []);

  /**
   * Dragging emits a stream of layouts; a debounce keeps that to one write
   * per gesture rather than one per frame. Add/remove/reset call the API
   * directly instead, since those are single deliberate acts.
   */
  const queueSave = useCallback(
    (next: DashboardLayout) => {
      untouched.current = null;
      pending.current = next;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, 700);
    },
    [flush]
  );

  // Keep the latest flush reachable from listeners registered once, without
  // re-subscribing them on every render.
  const flushRef = useRef(flush);
  useLayoutEffect(() => {
    flushRef.current = flush;
  });

  /**
   * Never drop a debounced save.
   *
   * The debounce means a resize is still pending for up to 700ms after the
   * user lets go. Simply clearing the timer on unmount — which is what this
   * used to do — silently discarded that write whenever someone resized a
   * widget and navigated away before it fired, so the layout reverted on
   * their next visit.
   *
   * On unmount we flush instead. Next.js client-side navigation only unmounts
   * the component, the document stays alive, so the request completes
   * normally. `pagehide` covers the harder case of the tab actually closing,
   * where `keepalive` on the request is what gets it out the door.
   */
  useEffect(() => {
    const flushNow = () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      void flushRef.current();
    };
    window.addEventListener("pagehide", flushNow);
    return () => {
      window.removeEventListener("pagehide", flushNow);
      flushNow();
    };
  }, []);

  const applyAndSave = useCallback(
    (next: DashboardLayout) => {
      setLayout(next);
      queueSave(next);
    },
    [queueSave]
  );

  const mergeGridLayout = useCallback(
    (next: Layout): DashboardLayout =>
      reconcileLayout({
        v: 1,
        items: next.map((item) => ({
          i: item.i,
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
        })),
        hidden: layout.hidden,
      }),
    [layout.hidden]
  );

  /**
   * Live geometry while a drag or resize is in flight, and whenever
   * react-grid-layout reflows the board on its own. Updates local state only —
   * deliberately does NOT persist.
   */
  const handleGridLayoutChange = useCallback(
    (next: Layout) => {
      const merged = mergeGridLayout(next);
      if (sameGeometry(layout, merged)) return;
      setLayout(merged);
    },
    [layout, mergeGridLayout]
  );

  /**
   * The user let go of a widget. This is the only path that writes a grid
   * arrangement back to the server.
   *
   * Persisting from onLayoutChange instead looks equivalent but is not:
   * react-grid-layout also fires it when it reflows the board itself — on
   * mount, and on any container width change — so merely opening the page (or
   * resizing the window) would save a layout the user never chose, on top of
   * the one they did. It also made "Reset to default" look broken: the reset
   * landed, then the very next reflow saved over it.
   */
  const handleGridLayoutCommit = useCallback(
    (next: Layout) => {
      const merged = mergeGridLayout(next);
      if (sameGeometry(layout, merged)) return;
      setLayout(merged);
      queueSave(merged);
    },
    [layout, mergeGridLayout, queueSave]
  );

  const handleRemove = useCallback(
    (id: WidgetId) => applyAndSave(removeWidget(layout, id)),
    [applyAndSave, layout]
  );
  const handleAdd = useCallback(
    (id: WidgetId) => applyAndSave(addWidget(layout, id)),
    [applyAndSave, layout]
  );
  const handleMove = useCallback(
    (id: WidgetId, direction: -1 | 1) =>
      applyAndSave(moveWidget(layout, id, direction)),
    [applyAndSave, layout]
  );

  const handleReset = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    untouched.current = null;
    pending.current = null;
    setSaveState("saving");
    try {
      const res = await fetch("/api/dashboard/layout", { method: "DELETE" });
      if (!res.ok) throw new Error("reset failed");
      const data = await res.json();
      setLayout(reconcileLayout(data.layout));
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, []);

  const addable = availableWidgets(layout);

  // Where the "⋯" menu goes: a slot in PlanView's tabs row. Read through
  // useSyncExternalStore so the server renders nothing there and the client
  // picks the element up once it exists.
  const menuSlot = useSyncExternalStore(
    noopSubscribe,
    () => document.getElementById(DASHBOARD_MENU_SLOT_ID),
    () => null
  );

  return (
    <div className="pickl-dashboard">
      {/*
        The board's own menu lives in the page's tabs row (PlanView renders
        the slot), beside "Repeating meals": arranging the board is something
        done once in a while, so it is one quiet "⋯" rather than three
        buttons above the week every day. Hidden on a phone (see
        .pickl-dashboard-menu in globals.css): below the phone breakpoint the
        board is a plain list, so every control here would rearrange a layout
        the reader can't see.
      */}
      {menuSlot &&
        createPortal(
          <OverflowMenu
            label="Arrange this page"
            className="pickl-dashboard-menu"
            icon={<LayoutDashboard size={17} aria-hidden="true" />}
          >
            <OverflowMenu.Item as="button" type="button" onClick={() => void startEditing()}>
              Edit layout
            </OverflowMenu.Item>
            {addable.length > 0 && (
              <>
                <OverflowMenu.Divider />
                <OverflowMenu.Header>Put back</OverflowMenu.Header>
                {addable.map((meta) => (
                  <OverflowMenu.Item key={meta.id} as="button" type="button" onClick={() => handleAdd(meta.id)}>
                    {meta.title}
                  </OverflowMenu.Item>
                ))}
              </>
            )}
            <OverflowMenu.Divider />
            <OverflowMenu.Item as="button" type="button" onClick={handleReset}>
              <RotateCcw size={16} aria-hidden="true" />
              Reset to default layout
            </OverflowMenu.Item>
          </OverflowMenu>,
          menuSlot
        )}

      {/* Saves are announced whether or not the edit bar is showing. */}
      <span className="visually-hidden" role="status" aria-live="polite">
        {saveState === "saving" && "Saving layout…"}
        {saveState === "saved" && "Layout saved."}
        {saveState === "error" && "Couldn't save your layout."}
      </span>

      {editing && (
        <div className="pickl-dashboard-toolbar pickl-edit-bar">
          <div className="pickl-edit-bar-text">
            <strong>Editing layout.</strong>{" "}
            Drag a widget by its title to move it, or its bottom-right corner to resize. The ↑ ↓
            buttons do the same from the keyboard. Hiding a widget deletes nothing.
            {saveState === "error" && <span className="text-danger"> Couldn&apos;t save your layout.</span>}
          </div>
          <div className="d-flex flex-wrap gap-2">
            <Dropdown>
              <Dropdown.Toggle
                variant="outline-secondary"
                size="sm"
                id="dashboard-add-widget"
                disabled={addable.length === 0}
              >
                Add widget
              </Dropdown.Toggle>
              <Dropdown.Menu>
                {addable.map((meta) => (
                  <Dropdown.Item key={meta.id} onClick={() => handleAdd(meta.id)}>
                    <div className="fw-semibold">{meta.title}</div>
                    <div className="small text-body-secondary">{meta.description}</div>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown>
            <Button variant="outline-secondary" size="sm" onClick={handleReset}>
              Reset to default
            </Button>
            <Button variant="primary" size="sm" onClick={stopEditing}>
              Done
            </Button>
          </div>
        </div>
      )}

      {layout.items.length === 0 ? (
        <div className="border rounded p-4 text-center">
          <p className="mb-2">
            You&apos;ve hidden every widget. Nothing has been deleted — your
            plan is still there.
          </p>
          <Button variant="primary" size="sm" onClick={handleReset}>
            Reset to default
          </Button>
        </div>
      ) : editing && Grid && !narrow ? (
        <Grid
          layout={layout}
          onLayoutChange={handleGridLayoutChange}
          onLayoutCommit={handleGridLayoutCommit}
          onRemove={handleRemove}
          onMove={handleMove}
        />
      ) : (
        <DashboardBoard layout={layout} />
      )}
    </div>
  );
}

/** The element PlanView renders for the board's menu. */
export const DASHBOARD_MENU_SLOT_ID = "pickl-dashboard-menu-slot";

const noopSubscribe = () => () => {};

function sameGeometry(a: DashboardLayout, b: DashboardLayout): boolean {
  if (a.items.length !== b.items.length) return false;
  const byId = new Map(a.items.map((item) => [item.i, item]));
  return b.items.every((item) => {
    const other = byId.get(item.i);
    return (
      !!other &&
      other.x === item.x &&
      other.y === item.y &&
      other.w === item.w &&
      other.h === item.h
    );
  });
}
