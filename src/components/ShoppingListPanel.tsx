"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button, ButtonGroup, Card, Form, ToggleButton } from "react-bootstrap";
import { ClipboardCopy, FileSpreadsheet, FileText, Plus } from "lucide-react";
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
import { useShoppingDays, useShoppingView } from "@/components/shopping/useShoppingView";
import OverflowMenu from "@/components/ui/OverflowMenu";
// Global, but only this panel (and what it renders) uses it; imported here so
// the shopping list's look travels with the shopping list.
import "@/styles/ui-shopping.css";
import { apiFetch, errorFrom } from "@/lib/apiFetch";
import { showToast } from "@/lib/toast";
import { weeksFromNow } from "@/lib/planLinks";
import {
  dayToAddTo,
  loadedRange,
  shownRange,
  weekTouches,
  type DateRange,
  type ShoppingDays,
} from "@/lib/shoppingDates";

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

/** Something added to a week's list by hand — or by Home Assistant. */
export interface ShoppingExtraData {
  id: string;
  text: string;
  onHand: boolean;
  /** The Sunday of the week it was added to. */
  week: string;
}

/** What the Export menu calls the days it takes. */
const DAYS_NAMES: Record<ShoppingDays, string> = {
  today: "Today",
  next7: "The next 7 days",
  week: "This week",
};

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
  range = null,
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
  /** Dates picked on the Shopping page. The list is for those, not the week. */
  range?: DateRange | null;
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
  const [chosenDays, setChosenDays] = useShoppingDays();
  // "Today" and the rest are only choices in the week that has today in it.
  const isThisWeek = !range && weeksFromNow(week, today) === 0;
  // What the server was asked for, and the part of it on screen.
  const loaded = range ?? loadedRange(week, today);
  const shown = isThisWeek ? shownRange(chosenDays, today) : loaded;
  const onlyToday = isThisWeek && chosenDays === "today";
  const [view, setView] = useShoppingView();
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
  const listKey = `${loaded.from}|${loaded.to}|${scope}|${requestedUserId}`;
  const [synced, setSynced] = useState({ initialDays, listKey });
  if (synced.initialDays !== initialDays || synced.listKey !== listKey) {
    // Items added by hand belong to one week of one plan. The fetch below
    // brings the right ones; until then, none beats another week's.
    if (synced.listKey !== listKey) setExtras(initialExtras);
    setSynced({ initialDays, listKey });
    setDays(initialDays);
  }

  // And once more from the API on arrival. Next's client router can hand back
  // a cached render of a page visited earlier, whose ticks are from then — so
  // ticking something on /plan and returning to /shopping showed the old
  // state. The server's ticks are the truth; ask for them.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ from: loaded.from, to: loaded.to, scope });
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
  }, [scope, requestedUserId, loaded.from, loaded.to]);

  const { from, to } = shown;
  const visibleDays = useMemo(() => days.filter((d) => d.date >= from && d.date <= to), [days, from, to]);
  const visibleExtras = useMemo(() => extras.filter((x) => weekTouches(x.week, { from, to })), [extras, from, to]);

  const stapleOf = useMemo(() => stapleLineMatcher(staples), [staples]);
  // Both views need it: Combined for its aisles, By meal for the cupboard group.
  const combined = useMemo(
    () => buildCombinedList(visibleDays, visibleExtras, { staples, aisleCorrections }),
    [visibleDays, visibleExtras, staples, aisleCorrections]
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
    const id = lineId(date, mealType, recipeId, ingredientText);
    // Optimistic update.
    setLineStates(new Map([[id, nextOnHand]]));

    const res = await apiFetch("/api/shopping-list", {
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
      showToast("error", await errorFrom(res, "Could not update this item."));
    }
  }

  /**
   * Ticks a combined item: every line and extra under it, in one request and
   * one transaction. On failure each goes back to what it was — not to the
   * opposite, since some may already have been ticked on their own.
   */
  async function toggleCombined(item: CombinedShoppingItem, nextOnHand: boolean) {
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

    const res = await apiFetch("/api/shopping-list/bulk", {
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
      showToast("error", await errorFrom(res, "Could not update this item."));
    }
  }

  /** `?scope=&userId=` naming this list's calendar, for the extras routes. */
  function calendarQuery() {
    const params = new URLSearchParams({ scope });
    if (scope === "private") params.set("userId", requestedUserId);
    return params.toString();
  }

  // Which list is on screen, for an answer that arrives after it has changed.
  const currentList = useRef(listKey);
  useEffect(() => {
    currentList.current = listKey;
  }, [listKey]);

  async function addExtraItem(e: React.FormEvent) {
    e.preventDefault();
    const text = newExtra.trim();
    if (!text) return;
    setAdding(true);
    const res = await apiFetch("/api/shopping-list/extras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        week: dayToAddTo(shown, today),
        text,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });
    setAdding(false);
    const added = res.ok ? ((await res.json().catch(() => null)) as ShoppingExtraData | null) : null;
    if (!added) {
      // What was typed stays in the box, ready to be sent again.
      showToast("error", await errorFrom(res, "Could not add that."));
      return;
    }
    if (currentList.current === listKey) setExtras((prev) => [...prev, added]);
    setNewExtra("");
  }

  async function toggleExtra(id: string, onHand: boolean) {
    const flip = (value: boolean) =>
      setExtras((prev) => prev.map((x) => (x.id === id ? { ...x, onHand: value } : x)));
    flip(onHand);
    const res = await apiFetch(`/api/shopping-list/extras/${encodeURIComponent(id)}?${calendarQuery()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ onHand }),
    });
    if (!res.ok) {
      flip(!onHand);
      showToast("error", await errorFrom(res, "Could not update this item."));
    }
  }

  async function removeExtra(id: string) {
    const res = await apiFetch(`/api/shopping-list/extras/${encodeURIComponent(id)}?${calendarQuery()}`, {
      method: "DELETE",
    });
    if (!res.ok && res.status !== 404) {
      showToast("error", await errorFrom(res, "Could not remove this item."));
      return;
    }
    setExtras((prev) => prev.filter((x) => x.id !== id));
  }

  async function removeStaple(staple: StapleLike) {
    setStapleBusy(true);
    const res = await apiFetch(`/api/pantry-staples/${encodeURIComponent(staple.id)}`, { method: "DELETE" });
    setStapleBusy(false);
    if (!res.ok && res.status !== 404) {
      showToast("error", await errorFrom(res, "Could not remove that."));
      return;
    }
    setStaples((prev) => prev.filter((s) => s.id !== staple.id));
  }

  /**
   * Adds a staple. Household-wide and one tap away from a list row, so it
   * says what it did and offers to undo it — which removes the staple, and
   * every line it covered comes back as it was (staples never write ticks).
   */
  async function addStaple(name: string): Promise<boolean> {
    setStapleBusy(true);
    const res = await apiFetch("/api/pantry-staples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    setStapleBusy(false);
    const staple = res.ok ? ((await res.json().catch(() => null)) as StapleLike | null) : null;
    if (!staple) {
      showToast("error", await errorFrom(res, "Could not add that."));
      return false;
    }
    setStaples((prev) => (prev.some((s) => s.id === staple.id) ? prev : [...prev, staple]));
    if (res.status === 201) {
      // "Eggs is" reads wrong and so does "olive oil are"; a colon needs neither.
      showToast(
        "success",
        `Always in the cupboard now: ${staple.name}. That's for everyone in your household.`,
        { label: "Undo", run: () => void removeStaple(staple) }
      );
    } else {
      showToast("info", `${staple.name} is already one of your cupboard staples.`);
    }
    return true;
  }

  function alwaysHaveItem(item: CombinedShoppingItem) {
    const line = item.sources.find((s) => s.kind === "line");
    void addStaple(stapleNameFor(line?.text ?? item.label));
  }

  async function moveAisle(item: CombinedShoppingItem, aisle: AisleId | null) {
    setAisleBusy(true);
    const res =
      aisle === null
        ? await apiFetch(`/api/shopping-list/aisles?${new URLSearchParams({ foodKey: item.foodKey })}`, {
            method: "DELETE",
          })
        : await apiFetch("/api/shopping-list/aisles", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ foodKey: item.foodKey, aisle }),
          });
    setAisleBusy(false);
    if (!res.ok) {
      showToast("error", await errorFrom(res, "Could not move that."));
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

  function handleDownload(exportFormat: "txt" | "csv") {
    // Navigating to a route that answers with Content-Disposition, rather than
    // building a Blob here. A `blob:` URL never reaches an Android WebView's
    // DownloadListener, so the in-browser version of this button silently did
    // nothing inside the mobile shell. The server route shares the same
    // builders, so the file is byte-identical either way.
    const params = new URLSearchParams({ format: exportFormat, scope, view });
    if (range) {
      params.set("from", range.from);
      params.set("to", range.to);
    } else {
      params.set("week", week);
      params.set("mode", isThisWeek ? chosenDays : "week");
    }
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
      text = buildShoppingListText(toBuy, visibleExtras);
      html = buildShoppingListHtml(toBuy, visibleExtras);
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
    view === "combined" ? combined.groups.length === 0 : visibleDays.length === 0 && visibleExtras.length === 0;

  const radio = (group: string, value: string, label: React.ReactNode, checked: boolean, onChange: () => void) => (
    <ToggleButton
      id={`${ids}-${group}-${value}`}
      type="radio"
      variant="outline-secondary"
      size="sm"
      name={`${ids}-${group}`}
      value={value}
      checked={checked}
      onChange={onChange}
    >
      {label}
    </ToggleButton>
  );

  const body = (
    // A size container: the same panel is a full page on /shopping and a
    // column a quarter of the screen wide on /plan, and it lays itself out by
    // the room it has rather than by the window (see ui-shopping.css).
    <div className="pickl-shop-panel">
      {!bare && <Card.Title className="mb-3">🛒 Shopping List</Card.Title>}
      <div className="pickl-shop-controls">
        {isThisWeek && (
          <ButtonGroup className="pickl-segmented pickl-shop-days" aria-label="Which days">
            {radio("days", "today", "Today", chosenDays === "today", () => setChosenDays("today"))}
            {radio(
              "days",
              "next7",
              <>
                <span className="pickl-shop-long">Next </span>7 days
              </>,
              chosenDays === "next7",
              () => setChosenDays("next7")
            )}
            {radio(
              "days",
              "week",
              <>
                <span className="pickl-shop-long">This </span>
                <span className="pickl-shop-short">week</span>
              </>,
              chosenDays === "week",
              () => setChosenDays("week")
            )}
          </ButtonGroup>
        )}
        <ButtonGroup className="pickl-segmented pickl-shop-views" aria-label="How the list is arranged">
          {radio("view", "meal", "By meal", view === "meal", () => setView("meal"))}
          {radio("view", "combined", "Combined", view === "combined", () => setView("combined"))}
        </ButtonGroup>
        {/* Copy and both downloads take the list as it is shown: these days,
            this arrangement. The header says which, since the menu hides the
            switches it follows. */}
        <OverflowMenu
          label="Export this list"
          text={<span className="pickl-shop-export-text">Export</span>}
          className="pickl-shop-export"
        >
          <OverflowMenu.Header>
            {range ? "The dates you chose" : isThisWeek ? DAYS_NAMES[chosenDays] : "The full week"},{" "}
            {view === "combined" ? "by aisle" : "by meal"}
          </OverflowMenu.Header>
          <OverflowMenu.Item as="button" type="button" onClick={handleCopy} disabled={nothingToExport}>
            <ClipboardCopy size={16} aria-hidden="true" />
            Copy to clipboard
          </OverflowMenu.Item>
          <OverflowMenu.Divider />
          <OverflowMenu.Item
            as="button"
            type="button"
            onClick={() => handleDownload("txt")}
            disabled={nothingToExport}
          >
            <FileText size={16} aria-hidden="true" />
            Download text (.txt)
          </OverflowMenu.Item>
          <OverflowMenu.Item
            as="button"
            type="button"
            onClick={() => handleDownload("csv")}
            disabled={nothingToExport}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />
            Download CSV (.csv)
          </OverflowMenu.Item>
        </OverflowMenu>
      </div>

      {/* Always mounted, so a screen reader hears the result of a copy from a
          menu that has already closed. */}
      <div role="status" className="pickl-shop-status">
        {copyStatus === "copied" && <span className="text-success">Copied to clipboard!</span>}
        {copyStatus === "failed" && (
          <span className="text-danger">Could not copy — your browser may block clipboard access here.</span>
        )}
      </div>

      {/* At the top, where a list app keeps it: adding is the one thing done
          to the whole list. What is added lands in its aisle (Combined) or
          under "Added by hand" (By meal). */}
      <section aria-labelledby={`${ids}-add-heading`}>
        <h6 id={`${ids}-add-heading`} className="visually-hidden">
          Add to the list
        </h6>
        <Form onSubmit={addExtraItem} className="pickl-shop-add">
          <Plus size={18} className="pickl-shop-add-icon" aria-hidden="true" />
          <Form.Control
            value={newExtra}
            onChange={(e) => setNewExtra(e.target.value)}
            placeholder="Add something — milk, bin bags…"
            aria-label="Add an item to the list"
            maxLength={200}
            enterKeyHint="done"
          />
          <Button type="submit" size="sm" variant="outline-primary" disabled={adding || !newExtra.trim()}>
            Add
          </Button>
        </Form>
      </section>

      {visibleDays.length === 0 && (
        <p className="pickl-shop-empty pickl-shop-empty-lead">
          {range
            ? "Nothing planned for these days."
            : !isThisWeek
              ? weeksFromNow(week, today) < 0
                ? "Nothing was planned that week."
                : "Nothing planned that week yet — the jar's still shut."
              : `Nothing planned ${{ today: "today", next7: "for the next 7 days", week: "this week" }[chosenDays]} — the jar's still shut.`}
        </p>
      )}

      {view === "combined" ? (
        <>
          {visibleDays.length > 0 && combined.groups.length === 0 && (
            <p className="pickl-shop-empty pickl-shop-empty-lead">Nothing to buy — it&rsquo;s all in the cupboard.</p>
          )}
          <CombinedView
            list={combined}
            onToggle={toggleCombined}
            onMoveAisle={setAisleTarget}
            onAlwaysHave={alwaysHaveItem}
            onRemoveExtra={removeExtra}
          />
        </>
      ) : (
        <ByMealView
          days={visibleDays}
          showDayHeadings={!onlyToday}
          stapleOf={stapleOf}
          extras={visibleExtras}
          onToggle={toggleIngredient}
          onToggleExtra={toggleExtra}
          onRemoveExtra={removeExtra}
          onAlwaysHave={(text) => void addStaple(stapleNameFor(text))}
        />
      )}

      <CupboardGroup
        items={combined.cupboard}
        footer={
          showStaplesManager ? null : (
            <p className="small text-body-secondary mt-2 mb-0">
              Change what&rsquo;s always in the cupboard on the <Link href="/shopping">Shopping page</Link>.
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
    </div>
  );

  if (bare) return body;

  return (
    <Card className="mt-4">
      <Card.Body>{body}</Card.Body>
    </Card>
  );
}
