"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Button, ButtonGroup, Card, Form, ToggleButton } from "react-bootstrap";
import { ClipboardCopy, FileSpreadsheet, FileText, Plus } from "lucide-react";
import type { MealType, Scope } from "@/db/schema";
import type { AisleId } from "@/lib/aisles";
import { parseIngredient } from "@/lib/ingredientParse";
import { lineReader } from "@/lib/recipeAmounts";
import type { StapleLike } from "@/lib/pantryStapleMatch";
import type { UnitSystem } from "@/lib/unitSystem";
import {
  buildCombinedList,
  daysInUnits,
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
import ListStatus from "@/components/shopping/ListStatus";
import PantryStaplesManager from "@/components/shopping/PantryStaplesManager";
import { useShoppingList } from "@/components/shopping/useShoppingList";
import { useShoppingDays, useShoppingView } from "@/components/shopping/useShoppingView";
import OverflowMenu from "@/components/ui/OverflowMenu";
// Global, but only this panel (and what it renders) uses it; imported here so
// the shopping list's look travels with the shopping list.
import "@/styles/ui-shopping.css";
import { apiFetch, errorFrom } from "@/lib/apiFetch";
import { newId } from "@/lib/newId";
import {
  MAX_EXTRA_LENGTH,
  type ShoppingChange,
  type ShoppingExtraData,
  type ShoppingListDayData,
} from "@/lib/shoppingChanges";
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

/** What the Export menu calls the days it takes. */
const DAYS_NAMES: Record<ShoppingDays, string> = {
  today: "Today",
  next7: "The next 7 days",
  week: "This week",
};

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
  units,
  initialDays,
  initialExtras = [],
  initialStaples = [],
  initialAisleCorrections = {},
  savedCopy,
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
  /** What the person looking reads amounts in, whoever's list it is. */
  units: UnitSystem;
  initialDays: ShoppingListDayData[];
  /**
   * The week's extras, when the page has them to hand. Optional: the plan
   * dashboard's widget leaves it out and the panel's first look fills them in.
   */
  initialExtras?: ShoppingExtraData[];
  /** The household's pantry staples, when the page has them; else fetched like extras. */
  initialStaples?: StapleLike[];
  /** The household's aisle corrections (foodKey → aisle id); else fetched. */
  initialAisleCorrections?: Record<string, string>;
  /** Set on the offline page, where the list is this device's own copy: the days it has, and from when. */
  savedCopy?: { range: DateRange; asOf: number };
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
  const [newExtra, setNewExtra] = useState("");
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

  const {
    data: { days, extras, staples, aisleCorrections },
    range: has,
    change,
    patch,
    ...status
  } = useShoppingList({
    owner: { scope, userId: scope === "private" ? requestedUserId : "" },
    range: loaded,
    picked: range !== null,
    units,
    initial: { days: initialDays, extras: initialExtras, staples: initialStaples, aisleCorrections: initialAisleCorrections },
    savedCopy,
  });

  const { from, to } = shown;
  const visibleDays = useMemo(() => days.filter((d) => d.date >= from && d.date <= to), [days, from, to]);
  const visibleExtras = useMemo(() => extras.filter((x) => weekTouches(x.week, { from, to })), [extras, from, to]);

  const stapleOf = useMemo(() => stapleLineMatcher(staples), [staples]);
  // Both views need it: Combined for its aisles, By meal for the cupboard group.
  const combined = useMemo(
    () => buildCombinedList(visibleDays, visibleExtras, { staples, aisleCorrections, units }),
    [visibleDays, visibleExtras, staples, aisleCorrections, units]
  );
  const readLine = useMemo(() => lineReader(units), [units]);
  const converted = visibleDays.some((day) =>
    day.meals.some((meal) => meal.ingredients.some((ing) => readLine(ing.ingredientText) !== ing.ingredientText))
  );

  function toggleIngredient(
    date: string,
    mealType: MealType,
    recipeId: string,
    ingredientText: string,
    onHand: boolean
  ) {
    change([{ kind: "line", date, mealType, recipeId, ingredientText, onHand }]);
  }

  /** Ticks a combined item: every line and extra under it, sent together. */
  function toggleCombined(item: CombinedShoppingItem, onHand: boolean) {
    change(
      item.sources.map(
        (s): ShoppingChange =>
          s.kind === "extra"
            ? { kind: "extra", id: s.id, onHand }
            : { kind: "line", date: s.date, mealType: s.mealType, recipeId: s.recipeId, ingredientText: s.text, onHand }
      )
    );
  }

  function addExtraItem(e: React.FormEvent) {
    e.preventDefault();
    const text = newExtra.replace(/\s+/g, " ").trim();
    if (!text) return;
    change([{ kind: "add", id: newId(), week: dayToAddTo(shown, today), text }]);
    setNewExtra("");
  }

  const toggleExtra = (id: string, onHand: boolean) => change([{ kind: "extra", id, onHand }]);
  const removeExtra = (id: string) => change([{ kind: "remove", id }]);

  async function removeStaple(staple: StapleLike) {
    setStapleBusy(true);
    const res = await apiFetch(`/api/pantry-staples/${encodeURIComponent(staple.id)}`, { method: "DELETE" });
    setStapleBusy(false);
    if (!res.ok && res.status !== 404) {
      showToast("error", await errorFrom(res, "Could not remove that."));
      return;
    }
    patch((list) => ({ ...list, staples: list.staples.filter((s) => s.id !== staple.id) }));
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
    patch((list) =>
      list.staples.some((s) => s.id === staple.id) ? list : { ...list, staples: [...list.staples, staple] }
    );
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
    patch((list) => {
      const next = { ...list.aisleCorrections };
      if (aisle === null) delete next[item.foodKey];
      else next[item.foodKey] = aisle;
      return { ...list, aisleCorrections: next };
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
      const toBuy = daysInUnits(daysWithoutStaples(visibleDays, staples), units);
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

  // Copying is done here, but a download is made by the server.
  const away = status.link !== "ok";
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
            disabled={nothingToExport || away}
          >
            <FileText size={16} aria-hidden="true" />
            Download text (.txt)
          </OverflowMenu.Item>
          <OverflowMenu.Item
            as="button"
            type="button"
            onClick={() => handleDownload("csv")}
            disabled={nothingToExport || away}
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
            maxLength={MAX_EXTRA_LENGTH}
            enterKeyHint="done"
          />
          <Button type="submit" size="sm" variant="outline-primary" disabled={!newExtra.trim()}>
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
          readLine={readLine}
          stapleOf={stapleOf}
          extras={visibleExtras}
          onToggle={toggleIngredient}
          onToggleExtra={toggleExtra}
          onRemoveExtra={removeExtra}
          onAlwaysHave={(text) => void addStaple(stapleNameFor(text))}
        />
      )}

      {converted && (
        <p className="pickl-shop-units">
          Recipes&rsquo; amounts are converted to {units} and rounded.
          {!savedCopy && (
            <>
              {" "}
              <Link href="/preferences?section=appearance">Change</Link>
            </>
          )}
        </p>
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

      <ListStatus {...status} endsEarly={has.to < shown.to ? has.to : null} />
    </div>
  );

  if (bare) return body;

  return (
    <Card className="mt-4">
      <Card.Body>{body}</Card.Body>
    </Card>
  );
}
