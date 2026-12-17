"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import {
  Alert,
  Button,
  ButtonGroup,
  Card,
  Form,
  Table,
  ToggleButton,
} from "react-bootstrap";
import type { MealType, Scope } from "@/db/schema";
import type { AisleId } from "@/lib/aisles";
import { parseIngredient } from "@/lib/ingredientParse";
import type { StapleLike } from "@/lib/pantryStapleMatch";
import {
  buildCombinedList,
  daysWithoutStaples,
  stapleLineMatcher,
  type CombinedShoppingItem,
} from "@/lib/shoppingCombine";
// Download now goes through /api/shopping-list/export; only the clipboard
// path still formats in the browser.
import {
  buildCombinedHtml,
  buildCombinedText,
  buildShoppingListHtml,
  buildShoppingListText,
} from "@/lib/shoppingListExport";
import AisleSheet from "@/components/shopping/AisleSheet";
import ByMealView from "@/components/shopping/ByMealView";
import CombinedView from "@/components/shopping/CombinedView";
import CupboardGroup from "@/components/shopping/CupboardGroup";
import PantryStaplesManager from "@/components/shopping/PantryStaplesManager";
import { useShoppingView } from "@/components/shopping/useShoppingView";

export interface ShoppingListIngredientData {
  ingredientText: string;
  onHand: boolean;
}

export interface ShoppingListMealData {
  mealType: MealType;
  recipeId: string;
  recipeName: string;
  ingredients: ShoppingListIngredientData[];
}

export interface ShoppingListDayData {
  date: string;
  dayOfWeek: string;
  meals: ShoppingListMealData[];
}

/** Something added to the week's list by hand — or by Home Assistant. */
export interface ShoppingExtraData {
  id: string;
  text: string;
  onHand: boolean;
}

type ViewMode = "today" | "week";

/** A line's identity, as shopping_list_status keys it. */
function lineId(date: string, mealType: string, recipeId: string, ingredientText: string) {
  return `${date}|${mealType}|${recipeId}|${ingredientText}`;
}

/** Sets the on-hand state of the named lines, leaving every other line as it is. */
function applyLineStates(list: ShoppingListDayData[], states: Map<string, boolean>): ShoppingListDayData[] {
  return list.map((day) => ({
    ...day,
    meals: day.meals.map((meal) => ({
      ...meal,
      ingredients: meal.ingredients.map((ing) => {
        const next = states.get(lineId(day.date, meal.mealType, meal.recipeId, ing.ingredientText));
        return next === undefined ? ing : { ...ing, onHand: next };
      }),
    })),
  }));
}

/**
 * What "Always have this" calls the staple: the food as the line wrote it,
 * without amount or preparation — "Sea salt" from "1 tsp sea salt, to taste".
 */
function stapleNameFor(text: string): string {
  const food = parseIngredient(text).food.trim() || text.trim();
  return food ? food[0].toUpperCase() + food.slice(1) : food;
}

export default function ShoppingListPanel({
  week,
  today,
  scope,
  requestedUserId,
  initialDays,
  initialExtras = [],
  initialStaples = [],
  initialAisleCorrections = {},
  showStaplesManager = false,
  bare = false,
}: {
  week: string;
  /** Today where the viewer is, from the server (see src/lib/viewerToday.ts). */
  today: string;
  scope: Scope;
  requestedUserId: string;
  initialDays: ShoppingListDayData[];
  /**
   * The week's extras, when the page has them to hand. Optional: the plan
   * dashboard's widget leaves it out and the fetch below fills them in.
   */
  initialExtras?: ShoppingExtraData[];
  /** The household's pantry staples, when the page has them; else fetched like extras. */
  initialStaples?: StapleLike[];
  /** The household's aisle corrections (foodKey → aisle id); else fetched. */
  initialAisleCorrections?: Record<string, string>;
  /**
   * Show the "Always in the cupboard" manager under the list. The Shopping
   * page does; the dashboard widget, which has less room, links there.
   */
  showStaplesManager?: boolean;
  /**
   * Drop the Card shell and the "🛒 Shopping List" title. Set when this panel
   * is rendered inside a dashboard widget, which supplies both already —
   * nesting a card in a card gave a doubled border and two competing
   * headings. Chrome only: every behaviour below is identical either way,
   * including the initialDays re-sync that keeps the list live after a shake.
   */
  bare?: boolean;
}) {
  const [days, setDays] = useState<ShoppingListDayData[]>(initialDays);
  const [extras, setExtras] = useState<ShoppingExtraData[]>(initialExtras);
  const [staples, setStaples] = useState<StapleLike[]>(initialStaples);
  const [aisleCorrections, setAisleCorrections] = useState<Record<string, string>>(initialAisleCorrections);
  const [newExtra, setNewExtra] = useState("");
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<ViewMode>("today");
  const [view, setView] = useShoppingView();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const [exportFormat, setExportFormat] = useState<"txt" | "csv">("txt");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [stapleBusy, setStapleBusy] = useState(false);
  const [aisleTarget, setAisleTarget] = useState<CombinedShoppingItem | null>(null);
  const [aisleBusy, setAisleBusy] = useState(false);
  const ids = useId();

  // Re-sync from the server whenever it hands us a new list — both when the
  // identity of "what plan we're viewing" changes (Household <-> Private, a
  // different user's plan, a different week) and after a plan write.
  //
  // Depending on `initialDays` rather than only on those three is what keeps
  // this panel live: shaking the jar or editing a slot ends in a
  // `router.refresh()` in PlanView, which re-runs the server component and
  // rebuilds this list from the same `getWeekPlan` data the grid above uses.
  // Without it the list sat stale until a manual reload. `initialDays` is a
  // prop reference, so this only fires when the server actually re-rendered —
  // local state changes here (ticking an ingredient) don't retrigger it, and
  // it adds no fetch of its own. Adjusted during render, so the old list never
  // paints after the new one has arrived.
  const [synced, setSynced] = useState({ initialDays, scope, requestedUserId, week });
  if (
    synced.initialDays !== initialDays ||
    synced.scope !== scope ||
    synced.requestedUserId !== requestedUserId ||
    synced.week !== week
  ) {
    setSynced({ initialDays, scope, requestedUserId, week });
    setDays(initialDays);
  }

  // And once more from the API on arrival. Next's client router can hand back
  // a cached render of a page visited earlier, whose ticks are from then — so
  // ticking something on /plan and returning to /shopping showed the old
  // state. The server's ticks are the truth; ask for them.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ week, scope });
    if (scope === "private") params.set("userId", requestedUserId);
    fetch(`/api/shopping-list?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            days?: ShoppingListDayData[];
            extras?: ShoppingExtraData[];
            staples?: StapleLike[];
            aisleCorrections?: Record<string, string>;
          } | null
        ) => {
          if (cancelled) return;
          if (data?.days) setDays(data.days);
          // Extras can change from outside this page — Home Assistant adding
          // milk — so they come from here too, not only from the server render.
          if (data?.extras) setExtras(data.extras);
          // Household-wide, and changed from any list: someone else's
          // "Always have this" should reach this one too.
          if (data?.staples) setStaples(data.staples);
          if (data?.aisleCorrections) setAisleCorrections(data.aisleCorrections);
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [scope, requestedUserId, week]);

  const visibleDays = useMemo(() => {
    if (mode === "week") return days;
    const todayDay = days.find((d) => d.date === today);
    return todayDay ? [todayDay] : [];
  }, [days, mode, today]);

  const stapleOf = useMemo(() => stapleLineMatcher(staples), [staples]);
  // Both views need it: Combined for its aisles, By meal for the cupboard group.
  const combined = useMemo(
    () => buildCombinedList(visibleDays, extras, { staples, aisleCorrections }),
    [visibleDays, extras, staples, aisleCorrections]
  );

  function setLineStates(states: Map<string, boolean>) {
    setDays((prev) => applyLineStates(prev, states));
  }

  function setExtraStates(states: Map<string, boolean>) {
    setExtras((prev) => prev.map((x) => (states.has(x.id) ? { ...x, onHand: states.get(x.id)! } : x)));
  }

  /**
   * Flips one ingredient line, identified by slot AND recipe.
   *
   * The recipe is part of the identity, not decoration: a dinner can hold a
   * main and a dessert, and two recipes sharing an ingredient would otherwise
   * tick each other off — on screen here, and in the database, which keys the
   * row the same way.
   */
  async function toggleIngredient(
    date: string,
    mealType: MealType,
    recipeId: string,
    ingredientText: string,
    nextOnHand: boolean
  ) {
    setError(null);
    const id = lineId(date, mealType, recipeId, ingredientText);
    // Optimistic update.
    setLineStates(new Map([[id, nextOnHand]]));

    const res = await fetch("/api/shopping-list", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date,
        mealType,
        recipeId,
        ingredientText,
        onHand: nextOnHand,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });

    if (!res.ok) {
      // Revert on failure.
      setLineStates(new Map([[id, !nextOnHand]]));
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not update this item.");
    }
  }

  /**
   * Ticks a combined item: every line and extra under it, in one request and
   * one transaction. On failure each goes back to what it was — not to the
   * opposite, since some may already have been ticked on their own.
   */
  async function toggleCombined(item: CombinedShoppingItem, nextOnHand: boolean) {
    setError(null);
    const lines = new Map<string, boolean>();
    const extraStates = new Map<string, boolean>();
    const body = {
      lines: [] as { date: string; mealType: MealType; recipeId: string; ingredientText: string }[],
      extraIds: [] as string[],
    };
    for (const s of item.sources) {
      if (s.kind === "extra") {
        extraStates.set(s.id, s.onHand);
        body.extraIds.push(s.id);
      } else {
        lines.set(lineId(s.date, s.mealType, s.recipeId, s.text), s.onHand);
        body.lines.push({ date: s.date, mealType: s.mealType, recipeId: s.recipeId, ingredientText: s.text });
      }
    }
    setLineStates(new Map([...lines.keys()].map((k) => [k, nextOnHand])));
    setExtraStates(new Map([...extraStates.keys()].map((k) => [k, nextOnHand])));

    const res = await fetch("/api/shopping-list/bulk", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        onHand: nextOnHand,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });
    if (!res.ok) {
      setLineStates(lines);
      setExtraStates(extraStates);
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not update this item.");
    }
  }

  /** `?scope=&userId=` naming this list's calendar, for the extras routes. */
  function calendarQuery() {
    const params = new URLSearchParams({ scope });
    if (scope === "private") params.set("userId", requestedUserId);
    return params.toString();
  }

  async function addExtraItem(e: React.FormEvent) {
    e.preventDefault();
    const text = newExtra.trim();
    if (!text) return;
    setError(null);
    setAdding(true);
    const res = await fetch("/api/shopping-list/extras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        week,
        text,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });
    setAdding(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Could not add that.");
      return;
    }
    setExtras((prev) => [...prev, data as ShoppingExtraData]);
    setNewExtra("");
  }

  async function toggleExtra(id: string, onHand: boolean) {
    setError(null);
    const flip = (value: boolean) =>
      setExtras((prev) => prev.map((x) => (x.id === id ? { ...x, onHand: value } : x)));
    flip(onHand);
    const res = await fetch(`/api/shopping-list/extras/${encodeURIComponent(id)}?${calendarQuery()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ onHand }),
    });
    if (!res.ok) {
      flip(!onHand);
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not update this item.");
    }
  }

  async function removeExtra(id: string) {
    setError(null);
    const res = await fetch(`/api/shopping-list/extras/${encodeURIComponent(id)}?${calendarQuery()}`, {
      method: "DELETE",
    });
    if (!res.ok && res.status !== 404) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not remove this item.");
      return;
    }
    setExtras((prev) => prev.filter((x) => x.id !== id));
  }

  async function removeStaple(staple: StapleLike) {
    setError(null);
    setStapleBusy(true);
    const res = await fetch(`/api/pantry-staples/${encodeURIComponent(staple.id)}`, { method: "DELETE" });
    setStapleBusy(false);
    if (!res.ok && res.status !== 404) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not remove that.");
      return;
    }
    setStaples((prev) => prev.filter((s) => s.id !== staple.id));
    setNotice(null);
  }

  /**
   * Adds a staple. Household-wide and one tap away from a list row, so it
   * says what it did and offers to undo it — which removes the staple, and
   * every line it covered comes back as it was (staples never write ticks).
   */
  async function addStaple(name: string): Promise<boolean> {
    setError(null);
    setStapleBusy(true);
    const res = await fetch("/api/pantry-staples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    setStapleBusy(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || "Could not add that.");
      return false;
    }
    const staple = data as StapleLike;
    setStaples((prev) => (prev.some((s) => s.id === staple.id) ? prev : [...prev, staple]));
    setNotice(
      res.status === 201
        ? {
            // "Eggs is" reads wrong and so does "olive oil are"; a colon
            // needs neither.
            text: `Always in the cupboard now: ${staple.name}. That's for everyone in your household.`,
            undo: () => void removeStaple(staple),
          }
        : { text: `${staple.name} is already one of your cupboard staples.` }
    );
    return true;
  }

  function alwaysHaveItem(item: CombinedShoppingItem) {
    const line = item.sources.find((s) => s.kind === "line");
    void addStaple(stapleNameFor(line?.text ?? item.label));
  }

  async function moveAisle(item: CombinedShoppingItem, aisle: AisleId | null) {
    setError(null);
    setAisleBusy(true);
    const res =
      aisle === null
        ? await fetch(`/api/shopping-list/aisles?${new URLSearchParams({ foodKey: item.foodKey })}`, {
            method: "DELETE",
          })
        : await fetch("/api/shopping-list/aisles", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ foodKey: item.foodKey, aisle }),
          });
    setAisleBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not move that.");
      return;
    }
    setAisleCorrections((prev) => {
      const next = { ...prev };
      if (aisle === null) delete next[item.foodKey];
      else next[item.foodKey] = aisle;
      return next;
    });
    setAisleTarget(null);
  }

  function handleDownload() {
    // Navigating to a route that answers with Content-Disposition, rather than
    // building a Blob here. A `blob:` URL never reaches an Android WebView's
    // DownloadListener, so the in-browser version of this button silently did
    // nothing inside the mobile shell. The server route shares the same
    // builders, so the file is byte-identical either way.
    const params = new URLSearchParams({ week, mode, format: exportFormat, scope, view });
    if (scope === "private" && requestedUserId) {
      params.set("userId", requestedUserId);
    }
    // A download from an API route, not a page: router.push would try to
    // render it as one, so this has to be a real navigation.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/shopping-list/export?${params.toString()}`;
  }

  async function handleCopy() {
    // Staples are not things to buy, so neither view's copy lists them.
    let text: string;
    let html: string;
    if (view === "combined") {
      text = buildCombinedText(combined);
      html = buildCombinedHtml(combined);
    } else {
      const toBuy = daysWithoutStaples(visibleDays, staples);
      text = buildShoppingListText(toBuy, extras);
      html = buildShoppingListHtml(toBuy, extras);
    }
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([text], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
    setTimeout(() => setCopyStatus("idle"), 2500);
  }

  const nothingToExport =
    view === "combined" ? combined.groups.length === 0 : visibleDays.length === 0 && extras.length === 0;

  const addForm = (
    <Form onSubmit={addExtraItem} className="d-flex gap-2" style={{ maxWidth: "28rem" }}>
      <Form.Control
        size="sm"
        value={newExtra}
        onChange={(e) => setNewExtra(e.target.value)}
        placeholder="Add something — milk, bin bags…"
        aria-label="Add an item to this week's list"
        maxLength={200}
      />
      <Button type="submit" size="sm" variant="outline-secondary" disabled={adding || !newExtra.trim()}>
        Add
      </Button>
    </Form>
  );

  const body = (
    <>
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          {!bare && <Card.Title className="mb-0">🛒 Shopping List</Card.Title>}
          <div className="d-flex flex-wrap gap-2">
            <ButtonGroup className="pickl-segmented" aria-label="Which days">
              <ToggleButton
                id={`${ids}-mode-today`}
                type="radio"
                variant="outline-secondary"
                size="sm"
                name={`${ids}-mode`}
                value="today"
                checked={mode === "today"}
                onChange={() => setMode("today")}
              >
                Today
              </ToggleButton>
              <ToggleButton
                id={`${ids}-mode-week`}
                type="radio"
                variant="outline-secondary"
                size="sm"
                name={`${ids}-mode`}
                value="week"
                checked={mode === "week"}
                onChange={() => setMode("week")}
              >
                Full Week
              </ToggleButton>
            </ButtonGroup>
            <ButtonGroup className="pickl-segmented" aria-label="How the list is arranged">
              <ToggleButton
                id={`${ids}-view-meal`}
                type="radio"
                variant="outline-secondary"
                size="sm"
                name={`${ids}-view`}
                value="meal"
                checked={view === "meal"}
                onChange={() => setView("meal")}
              >
                By meal
              </ToggleButton>
              <ToggleButton
                id={`${ids}-view-combined`}
                type="radio"
                variant="outline-secondary"
                size="sm"
                name={`${ids}-view`}
                value="combined"
                checked={view === "combined"}
                onChange={() => setView("combined")}
              >
                Combined
              </ToggleButton>
            </ButtonGroup>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <Form.Select
            size="sm"
            style={{ width: "auto" }}
            value={exportFormat}
            onChange={(e) => setExportFormat(e.target.value as "txt" | "csv")}
            aria-label="Export file format"
          >
            <option value="txt">Text (.txt)</option>
            <option value="csv">CSV (.csv)</option>
          </Form.Select>
          <Button size="sm" variant="outline-secondary" onClick={handleDownload} disabled={nothingToExport}>
            ⬇️ Download
          </Button>
          <Button size="sm" variant="outline-secondary" onClick={handleCopy} disabled={nothingToExport}>
            📋 Copy
          </Button>
          {copyStatus === "copied" && (
            <span className="text-success small">Copied to clipboard!</span>
          )}
          {copyStatus === "failed" && (
            <span className="text-danger small">
              Could not copy — your browser may block clipboard access here.
            </span>
          )}
        </div>

        {error && (
          <Alert variant="danger" dismissible onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {notice && (
          <Alert variant="success" dismissible onClose={() => setNotice(null)} className="py-2">
            <span className="me-2">{notice.text}</span>
            {notice.undo && (
              <Button variant="link" size="sm" className="p-0 align-baseline" onClick={notice.undo} disabled={stapleBusy}>
                Undo
              </Button>
            )}
          </Alert>
        )}

        {visibleDays.length === 0 && (
          <p className="text-muted fst-italic mb-3">
            {mode === "today"
              ? "Nothing planned today — the jar's still shut."
              : "Nothing planned this week — the jar's still shut."}
          </p>
        )}

        {view === "combined" ? (
          <>
            {visibleDays.length > 0 && combined.groups.length === 0 && (
              <p className="text-muted fst-italic mb-3">Nothing to buy — it&rsquo;s all in the cupboard.</p>
            )}
            <CombinedView
              list={combined}
              onToggle={toggleCombined}
              onMoveAisle={setAisleTarget}
              onAlwaysHave={alwaysHaveItem}
              onRemoveExtra={removeExtra}
            />
            {/* Extras are in their aisles above; this is only the way in. */}
            <section aria-labelledby={`${ids}-add-heading`} className="mt-3">
              <h6 id={`${ids}-add-heading`} className="visually-hidden">
                Add to this week&rsquo;s list
              </h6>
              {addForm}
            </section>
          </>
        ) : (
          <>
            <ByMealView
              days={visibleDays}
              showDayHeadings={mode === "week"}
              stapleOf={stapleOf}
              onToggle={toggleIngredient}
              onAlwaysHave={(text) => void addStaple(stapleNameFor(text))}
            />

            {/* Extras belong to the week, not a day, so they show in both views:
                on today's trip to the shop they are still what you went for. */}
            <section aria-labelledby={`${ids}-extras-heading`} className="mt-3">
              <h6 id={`${ids}-extras-heading`} className="border-bottom pb-1 mb-2">
                Extras
              </h6>
              {extras.length > 0 && (
                <div className="table-responsive mb-2">
                  <Table size="sm" bordered className="mb-0 align-middle">
                    <tbody>
                      {extras.map((extra) => (
                        <tr key={extra.id}>
                          <td style={{ width: 32 }}>
                            <Form.Check
                              type="checkbox"
                              checked={extra.onHand}
                              onChange={(e) => toggleExtra(extra.id, e.target.checked)}
                              aria-label={extra.onHand ? `Mark ${extra.text} as need to buy` : `Mark ${extra.text} as on hand`}
                            />
                          </td>
                          <td className={extra.onHand ? "text-muted text-decoration-line-through" : undefined}>
                            {extra.text}
                          </td>
                          <td style={{ width: 40 }} className="text-end">
                            <Button
                              size="sm"
                              variant="link"
                              className="text-body-secondary p-0 px-1 text-decoration-none"
                              onClick={() => removeExtra(extra.id)}
                              aria-label={`Remove ${extra.text}`}
                              title="Remove"
                            >
                              ✕
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
              {addForm}
            </section>
          </>
        )}

        <CupboardGroup
          items={combined.cupboard}
          footer={
            showStaplesManager ? null : (
              <p className="small text-body-secondary mt-2 mb-0">
                Change what&rsquo;s always in the cupboard on the{" "}
                <Link href="/shopping">Shopping page</Link>.
              </p>
            )
          }
        />

        {showStaplesManager && (
          <PantryStaplesManager
            staples={staples}
            busy={stapleBusy}
            onAdd={addStaple}
            onRemove={(staple) => void removeStaple(staple)}
          />
        )}

        {aisleTarget && (
          <AisleSheet
            key={aisleTarget.key}
            show
            itemLabel={aisleTarget.label}
            foodKey={aisleTarget.foodKey}
            current={aisleTarget.aisle}
            corrected={aisleTarget.aisleCorrected}
            busy={aisleBusy}
            onClose={() => setAisleTarget(null)}
            onMove={(aisle) => void moveAisle(aisleTarget, aisle)}
            onReset={() => void moveAisle(aisleTarget, null)}
          />
        )}
    </>
  );

  if (bare) return body;

  return (
    <Card className="mt-4">
      <Card.Body>{body}</Card.Body>
    </Card>
  );
}
