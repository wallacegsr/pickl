"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Form, Spinner } from "react-bootstrap";
import { StickyNote } from "lucide-react";
import Sheet from "@/components/ui/Sheet";
import ListRow, { ListRows, ListSection } from "@/components/ui/ListRow";
import Chip, { ChipRow } from "@/components/ui/Chip";
import { matchesRecipeSearch } from "@/lib/recipeSearch";
import { tagKey } from "@/lib/tagNames";
import { MAX_PLAN_NOTE_LENGTH, NOTE_PRESETS } from "@/lib/planSlots";
import type { MealType } from "@/db/schema";
import type { RecipeOption } from "@/lib/planRecipes";
import PlanThumb from "./PlanThumb";
import { formatPlanDate, useBrowserLocale } from "./PlanDate";
import { todayDateString } from "@/lib/dates";

const MEAL_OPTIONS: { value: MealType; label: string }[] = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
];

/** Something already saved in this slot that can be moved elsewhere. */
export interface SlotMoveSource {
  entryId: string;
  label: string;
}

/** A day "Move to…" may send a meal to: today onwards, this week or one beside it. */
export interface SlotMoveTarget {
  date: string;
  label: string;
}

/** Rows drawn before "search to narrow it down" takes over. */
const MAX_ROWS = 60;
/** How many of each kind of suggestion to offer on an empty search. */
const SUGGESTIONS = 6;
/** The chip that means "ready in 30 minutes or less". */
const QUICK_MINUTES = 30;
/** Pause after typing before asking the server about ingredients. */
const SERVER_SEARCH_DEBOUNCE_MS = 250;

export interface SlotPickerChips {
  /** Tag names to offer as chips, in order. */
  tags: string[];
  /** Whether these came from the person's own choice or the default set. */
  custom: boolean;
}

/**
 * Choosing what goes in one meal slot.
 *
 * A sheet, not a form: search at the top, a list of recipes, a tick on the
 * ones chosen, Save. Tapping a row adds or removes it, so a slot holding two
 * recipes is the same gesture done twice.
 *
 * Before anything is typed it offers suggestions rather than the alphabet —
 * your favorites, then things you haven't cooked in a while — because "what
 * shall we have" is the actual question, and the answer is rarely the recipe
 * whose name starts with a number.
 *
 * Everything here filters the recipes it is handed, apart from asking the
 * server which ones mention an ingredient. PlanView fetches them as the picker
 * opens and does the saving; until they arrive a note can already be written
 * and what is in the slot is already listed.
 */
export default function SlotPicker({
  show,
  title,
  subtitle,
  recipes,
  recipesError,
  onRetryRecipes,
  savedNames,
  selectedIds,
  chips,
  saving,
  onChange,
  onSave,
  onCancel,
  note = "",
  onNoteChange,
  slotDate,
  slotMealType,
  moveSources = [],
  moveTargets = [],
  moving = false,
  onMove,
}: {
  show: boolean;
  title: string;
  subtitle: string;
  /** Every recipe this calendar can plan, for any meal; null while they load. */
  recipes: RecipeOption[] | null;
  /** Why they didn't load, if they didn't. */
  recipesError: string | null;
  onRetryRecipes: () => void;
  /** The names of what is saved in this slot, to show before the recipes arrive. */
  savedNames: { id: string; name: string }[];
  selectedIds: string[];
  chips: SlotPickerChips;
  saving: boolean;
  onChange: (ids: string[]) => void;
  onSave: () => void;
  onCancel: () => void;
  /**
   * Words instead of recipes ("Eating out"), as typed; "" for none. The
   * caller keeps it exclusive with `selectedIds` — a slot holds one or the
   * other — and saving a non-blank note replaces any recipes.
   */
  note?: string;
  onNoteChange?: (note: string) => void;
  /** The slot being edited, so "Move to…" can leave it out of its choices. */
  slotDate?: string;
  slotMealType?: MealType;
  /** What is saved in this slot now, each movable on its own. */
  moveSources?: SlotMoveSource[];
  moveTargets?: SlotMoveTarget[];
  moving?: boolean;
  onMove?: (entryId: string, toDate: string, toMealType: MealType) => void;
}) {
  const locale = useBrowserLocale();
  const [search, setSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [quickOnly, setQuickOnly] = useState(false);
  const [tagOn, setTagOn] = useState<string[]>([]);

  // Fresh each time it opens: last night's search is not this slot's question.
  // Adjusted during render when `show` turns on, so the old filters never paint.
  const [prevShow, setPrevShow] = useState(show);
  // "Move to…": which saved meal is having its destination chosen, and where.
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveDate, setMoveDate] = useState("");
  const [moveMeal, setMoveMeal] = useState<MealType>("dinner");
  if (show !== prevShow) {
    setPrevShow(show);
    if (show) {
      setSearch("");
      setFavoritesOnly(false);
      setQuickOnly(false);
      setTagOn([]);
      setMovingId(null);
    }
  }

  // Ingredient matches come from the server: the page no longer carries every
  // recipe's ingredient text (see the plan page). Names and tags still match
  // instantly here; these join the results a moment later. null = not asked.
  const [serverHits, setServerHits] = useState<Set<string> | null>(null);
  // Hits belong to the query that asked for them: keep them past a new
  // keystroke and "salmon"'s ingredient matches would sit under "chicken".
  const [prevSearch, setPrevSearch] = useState(search);
  if (search !== prevSearch) {
    setPrevSearch(search);
    setServerHits(null);
  }
  useEffect(() => {
    const q = search.trim();
    if (!q) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      // Both tabs: a private plan's pool holds shared recipes and your own.
      const ask = (tab: string) =>
        fetch(`/api/recipes/search?${new URLSearchParams({ q, tab, ids: "1" })}`)
          .then((r) => (r.ok ? (r.json() as Promise<{ ids: string[] }>) : null))
          .catch(() => null);
      const [shared, mine] = await Promise.all([ask("shared"), ask("mine")]);
      if (!cancelled) setServerHits(new Set([...(shared?.ids ?? []), ...(mine?.ids ?? [])]));
    }, SERVER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search]);

  // This meal's recipes only: a lunch slot offers what suits lunch.
  const pool = useMemo(
    () => (recipes ?? []).filter((r) => !slotMealType || r.pools.includes(slotMealType)),
    [recipes, slotMealType]
  );
  const byId = useMemo(() => new Map(pool.map((r) => [r.id, r])), [pool]);
  // One the pool lacks (still loading, or its meal types changed since it was
  // planned) is shown by the name it was saved with, so it can still be removed.
  const chosen = selectedIds.flatMap((id) => {
    const recipe = byId.get(id) ?? savedNames.find((s) => s.id === id);
    return recipe ? [recipe] : [];
  });

  const searching = search.trim().length > 0;
  const filtering = favoritesOnly || quickOnly || tagOn.length > 0;

  const matched = useMemo(() => {
    const keys = tagOn.map(tagKey);
    return pool.filter((r) => {
      if (favoritesOnly && !r.isFavorite) return false;
      if (quickOnly && (r.totalMinutes == null || r.totalMinutes > QUICK_MINUTES)) return false;
      if (keys.length > 0 && !keys.every((k) => r.tags.some((t) => tagKey(t) === k))) return false;
      return (
        // Ingredients are the server's half of the search; see serverHits.
        matchesRecipeSearch({ ...r, ingredients: "" }, search, { name: true, tags: true, ingredients: false }) ||
        Boolean(serverHits?.has(r.id))
      );
    });
  }, [pool, search, favoritesOnly, quickOnly, tagOn, serverHits]);

  /** Chosen recipes are never hidden by a search — they must stay removable. */
  const results = useMemo(() => matched.filter((r) => !selectedIds.includes(r.id)), [matched, selectedIds]);

  const favorites = useMemo(
    () => results.filter((r) => r.isFavorite).slice(0, SUGGESTIONS),
    [results]
  );
  const neglected = useMemo(() => {
    const seen = new Set(favorites.map((r) => r.id));
    return [...results]
      .filter((r) => !seen.has(r.id))
      // Never planned first, then longest ago.
      .sort((a, b) => (a.lastPlanned ?? "").localeCompare(b.lastPlanned ?? ""))
      .slice(0, SUGGESTIONS);
  }, [results, favorites]);

  // A household tag called "Quick" or "Favorites" would otherwise appear twice,
  // once as the built-in filter and once as itself.
  const tagChips = chips.tags.filter(
    (tag) => !["quick", "favorites", "favourites"].includes(tagKey(tag))
  );

  const showSuggestions = !searching && !filtering && (favorites.length > 0 || neglected.length > 0);
  const suggested = new Set([...favorites, ...neglected].map((r) => r.id));
  const rest = showSuggestions ? results.filter((r) => !suggested.has(r.id)) : results;
  const shown = rest.slice(0, MAX_ROWS);

  function toggle(id: string) {
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    );
  }

  const row = (recipe: RecipeOption | { id: string; name: string }, selected: boolean) => (
    <ListRow
      key={recipe.id}
      title={recipe.name}
      leading={
        "coverPhotoId" in recipe && recipe.coverPhotoId ? (
          <PlanThumb recipeId={recipe.id} photoId={recipe.coverPhotoId} size={40} />
        ) : undefined
      }
      meta={"pools" in recipe ? describe(recipe, locale) : undefined}
      selected={selected}
      onClick={() => toggle(recipe.id)}
    />
  );

  const noteText = note.trim();
  const canNote = Boolean(onNoteChange);

  /** Opens "Move to…" for one saved meal, defaulting to the next slot along. */
  function startMove(entryId: string) {
    const first = moveTargets.find((t) => slotDate && t.date > slotDate) ?? moveTargets[0];
    setMovingId(entryId);
    setMoveDate(first?.date ?? "");
    setMoveMeal(slotMealType ?? "dinner");
  }
  const moveIsNoop = moveDate === slotDate && moveMeal === slotMealType;

  return (
    <Sheet
      show={show}
      title={title}
      subtitle={subtitle}
      onClose={onCancel}
      onAction={onSave}
      busy={saving}
      footerNote={
        noteText ? (
          <>
            Saving puts this note in the slot instead of recipes ·{" "}
            <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => onNoteChange?.("")}>
              Clear note
            </button>
          </>
        ) : selectedIds.length > 0 ? (
          <>
            Tap a recipe to add or remove ·{" "}
            <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => onChange([])}>
              Clear
            </button>
          </>
        ) : (
          "Tap a recipe to add it. Saving with none chosen empties the slot."
        )
      }
      toolbar={
        <>
          <Form.Control
            type="search"
            className="mb-2"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search recipes"
            aria-label="Search recipes by name, tag or ingredient"
          />
          <ChipRow label="Narrow the list">
            <Chip
              label="★ Favorites"
              active={favoritesOnly}
              onClick={() => setFavoritesOnly(!favoritesOnly)}
              title="Only recipes you have starred"
            />
            <Chip
              label="Quick"
              active={quickOnly}
              onClick={() => setQuickOnly(!quickOnly)}
              title={`Prep and cook together, ${QUICK_MINUTES} minutes or less`}
            />
            {tagChips.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                active={tagOn.includes(tag)}
                onClick={() =>
                  setTagOn(tagOn.includes(tag) ? tagOn.filter((t) => t !== tag) : [...tagOn, tag])
                }
              />
            ))}
          </ChipRow>
        </>
      }
    >
      {chosen.length > 0 && (
        <>
          <ListSection>Chosen</ListSection>
          <ListRows label="Chosen recipes">{chosen.map((r) => row(r, true))}</ListRows>
        </>
      )}

      {/* Words instead of a recipe. Shown above the recipes while nothing is
          being searched for, since "we're out tonight" is answered before
          browsing the jar, not after. A note and recipes are exclusive: the
          page clears one when the other is chosen. */}
      {canNote && (!searching || noteText) && (
        <>
          <ListSection>Not cooking from a recipe</ListSection>
          <div className="pickl-slot-note-editor">
            <ChipRow label="Quick notes">
              {NOTE_PRESETS.map((preset) => (
                <Chip
                  key={preset}
                  label={preset}
                  active={noteText === preset}
                  onClick={() => onNoteChange?.(noteText === preset ? "" : preset)}
                />
              ))}
            </ChipRow>
            <div className="d-flex gap-2 align-items-center mt-2">
              <StickyNote size={16} aria-hidden="true" className="text-body-secondary flex-shrink-0" />
              <Form.Control
                size="sm"
                value={note}
                maxLength={MAX_PLAN_NOTE_LENGTH}
                onChange={(e) => onNoteChange?.(e.target.value)}
                placeholder="Something else — At Grandma's, say"
                aria-label="Note instead of a recipe"
              />
              {noteText && (
                <Button size="sm" variant="outline-secondary" onClick={() => onNoteChange?.("")}>
                  Clear
                </Button>
              )}
            </div>
            {noteText && (
              <p className="pickl-sheet-note mb-0 mt-1">
                This slot will say <em>{noteText}</em>. Tap a recipe instead to plan a meal.
              </p>
            )}
          </div>
        </>
      )}

      {showSuggestions && favorites.length > 0 && (
        <>
          <ListSection>Your favorites</ListSection>
          <ListRows label="Favorites">{favorites.map((r) => row(r, false))}</ListRows>
        </>
      )}

      {showSuggestions && neglected.length > 0 && (
        <>
          <ListSection>Not cooked lately</ListSection>
          <ListRows label="Not cooked lately">{neglected.map((r) => row(r, false))}</ListRows>
        </>
      )}

      {shown.length > 0 && (
        <>
          <ListSection>
            {searching || filtering
              ? `${matched.length} of ${pool.length}`
              : showSuggestions
                ? "Everything else"
                : "All recipes"}
          </ListSection>
          <ListRows label="Recipes">{shown.map((r) => row(r, false))}</ListRows>
        </>
      )}

      {rest.length > shown.length && (
        <p className="pickl-sheet-note mb-0 py-3">
          {rest.length - shown.length} more — search to narrow it down.
        </p>
      )}

      {recipes === null && (
        <div className="pickl-sheet-note py-4" role="status">
          {recipesError ? (
            <>
              {recipesError}{" "}
              <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={onRetryRecipes}>
                Try again
              </button>
            </>
          ) : (
            <>
              <Spinner animation="border" size="sm" className="me-2" aria-hidden="true" />
              Loading your recipes…
            </>
          )}
        </div>
      )}

      {recipes !== null && matched.length === 0 && (
        <p className="pickl-sheet-note mb-0 py-4">
          Nothing here matches. Clear the search or the filters to see all {pool.length}.
        </p>
      )}

      {/* The keyboard and phone way to move a meal; dragging on the grid is
          the shortcut, never the only route. Works on what is saved, so it
          closes the picker and any unsaved picks here are dropped. */}
      {onMove && moveSources.length > 0 && moveTargets.length > 0 && (
        <div className="pickl-slot-move">
          <ListSection>Move a meal</ListSection>
          {moveSources.map((source) => (
            <div key={source.entryId} className="pickl-slot-move-row">
              <div className="d-flex align-items-center gap-2">
                <span className="flex-grow-1">{source.label}</span>
                {movingId !== source.entryId && (
                  <Button size="sm" variant="outline-secondary" onClick={() => startMove(source.entryId)}>
                    Move to…
                  </Button>
                )}
              </div>
              {movingId === source.entryId && (
                <div className="d-flex flex-wrap gap-2 align-items-end mt-2">
                  <Form.Group controlId={`move-day-${source.entryId}`}>
                    <Form.Label className="small mb-1">Day</Form.Label>
                    <Form.Select size="sm" value={moveDate} onChange={(e) => setMoveDate(e.target.value)}>
                      {moveTargets.map((t) => (
                        <option key={t.date} value={t.date}>
                          {t.label}
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                  <Form.Group controlId={`move-meal-${source.entryId}`}>
                    <Form.Label className="small mb-1">Meal</Form.Label>
                    <Form.Select
                      size="sm"
                      value={moveMeal}
                      onChange={(e) => setMoveMeal(e.target.value as MealType)}
                    >
                      {MEAL_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                  <Button
                    size="sm"
                    disabled={moving || !moveDate || moveIsNoop}
                    onClick={() => onMove(source.entryId, moveDate, moveMeal)}
                  >
                    {moving ? "Moving…" : "Move"}
                  </Button>
                  <Button size="sm" variant="link" onClick={() => setMovingId(null)}>
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

/**
 * The quiet line under a recipe's name: when it was last cooked, how long it
 * takes, and its tags — whichever of those it actually has, in that order,
 * because the first two are what decides a weeknight.
 */
function describe(recipe: RecipeOption, locale: string | null): string {
  const parts: string[] = [];
  const last = recipe.lastPlanned;
  if (last === null) parts.push("Never cooked");
  else if (last) {
    const shown = locale ? formatPlanDate(last, locale) : last;
    // lastPlanned is the latest date it is on the plan, which can be ahead.
    parts.push(last > todayDateString() ? `Planned ${shown}` : `Last ${shown}`);
  }
  if (recipe.totalMinutes != null) parts.push(`${recipe.totalMinutes} min`);
  parts.push(...recipe.tags);
  return parts.join(" · ");
}
