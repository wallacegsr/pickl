"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Drag-to-resize widths for the meal plan's table columns.
 *
 * Widths live in localStorage rather than the database, unlike the dashboard
 * layout: a good width depends on the screen in front of you, so it should
 * not follow you to another one.
 *
 * Stored per column-set: turning the calendar overlay on adds a fifth column,
 * and widths chosen for four should not be reinterpreted as widths for five.
 */

const STORAGE_PREFIX = "pickl-plan-columns-v1";

/** Nothing may be dragged narrower than this. */
const MIN_WIDTH = 72;

export interface ColumnSpec {
  key: string;
  /** Share of the table this column gets before anyone drags anything. */
  defaultRatio: number;
}

function storageKey(keys: string[]) {
  return `${STORAGE_PREFIX}:${keys.join(",")}`;
}

function readStored(keys: string[]): Record<string, number> | null {
  try {
    const raw = window.localStorage.getItem(storageKey(keys));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const k of keys) {
      const v = parsed[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
      out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export function useResizableColumns(columns: ColumnSpec[]) {
  const keys = columns.map((c) => c.key);
  const keySig = keys.join(",");
  const tableRef = useRef<HTMLTableElement | null>(null);
  // What someone dragged them to, in pixels of the table as it was then; null
  // for the defaults. Only the proportions are used, so the columns still fit
  // when the table is a different width from the day they were dragged.
  const [chosen, setChosen] = useState<Record<string, number> | null>(null);

  // localStorage is only readable after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChosen(readStored(keySig.split(",")));
  }, [keySig]);

  const parts = columns.map((c) => chosen?.[c.key] ?? c.defaultRatio);
  const sum = parts.reduce((total, part) => total + part, 0);
  /** Each column's share of the table, as a CSS width. */
  const widths = Object.fromEntries(keys.map((k, i) => [k, `${((parts[i]! / sum) * 100).toFixed(3)}%`]));

  /** The columns as they are on screen right now, in pixels. */
  function measured(): Record<string, number> | null {
    const total = tableRef.current?.offsetWidth ?? 0;
    if (total <= 0) return null;
    return Object.fromEntries(keys.map((k, i) => [k, (parts[i]! / sum) * total]));
  }

  /**
   * Moves the divider after column `index`: that column grows and the next
   * one shrinks by the same amount, so the columns to the right stay put. Both
   * ends clamp at MIN_WIDTH, which is what stops a drag from collapsing a
   * neighbour to nothing.
   */
  function shifted(from: Record<string, number>, index: number, amount: number): Record<string, number> {
    const left = keys[index]!;
    const right = keys[index + 1]!;
    const delta = Math.max(MIN_WIDTH - from[left]!, Math.min(from[right]! - MIN_WIDTH, amount));
    return { ...from, [left]: from[left]! + delta, [right]: from[right]! - delta };
  }

  function persist(next: Record<string, number> | null) {
    try {
      if (next) window.localStorage.setItem(storageKey(keys), JSON.stringify(next));
      else window.localStorage.removeItem(storageKey(keys));
    } catch {
      // Private browsing, quota, etc. The widths still work for this visit.
    }
  }

  function startResize(index: number, startX: number) {
    const from = measured();
    if (!from || index + 1 >= keys.length) return;
    const onPointerMove = (e: PointerEvent) => setChosen(shifted(from, index, e.clientX - startX));
    const stop = (e: PointerEvent) => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      document.body.classList.remove("pickl-col-resizing");
      if (e.type === "pointercancel") {
        setChosen(chosen);
        return;
      }
      // A press that never moved chose nothing, and a double-click to reset
      // is two of them.
      if (e.clientX === startX) return;
      const next = shifted(from, index, e.clientX - startX);
      setChosen(next);
      persist(next);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    document.body.classList.add("pickl-col-resizing");
  }

  /** Keyboard equivalent, so resizing is not mouse-only. */
  function nudge(index: number, amount: number) {
    const from = measured();
    if (!from || index + 1 >= keys.length) return;
    const next = shifted(from, index, amount);
    setChosen(next);
    persist(next);
  }

  function reset() {
    setChosen(null);
    persist(null);
  }

  return { tableRef, widths, startResize, nudge, reset };
}
