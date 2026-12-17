import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  planSuggestions,
  recipes,
  type MealType,
  type PlanSuggestion,
  type Scope,
} from "@/db/schema";
import { getSlotEntries, isNoteEntry, ownerKey, setPlanEntry, MEAL_TYPE_LIST } from "@/lib/plan";

/**
 * Meals an assistant suggested, waiting for a person.
 *
 * An assistant token (see src/app/api/mcp) can read, and can leave a
 * suggestion here; nothing reaches the plan until someone who may edit that
 * calendar accepts it. That keeps a misheard voice command, or a model that
 * got carried away, a thing to turn down rather than a thing to undo.
 */

/** Pending suggestions kept per calendar. A new one past this retires the oldest. */
export const MAX_PENDING = 10;
/** Meals in one suggestion: three a day for a week. */
export const MAX_ITEMS = 21;
/** How far ahead a suggestion may reach. */
export const MAX_DAYS_AHEAD = 60;
export const MAX_NOTE_LENGTH = 500;

export interface SuggestionItem {
  date: string;
  mealType: MealType;
  recipeId: string;
}

export function parseItems(raw: string): SuggestionItem[] {
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(
      (i): i is SuggestionItem =>
        i &&
        typeof i.date === "string" &&
        typeof i.recipeId === "string" &&
        MEAL_TYPE_LIST.includes(i.mealType)
    );
  } catch {
    return [];
  }
}

export function createSuggestion(input: {
  householdId: string;
  scope: Scope;
  userId: string;
  items: SuggestionItem[];
  note: string | null;
  createdByUserId: string;
  source: string;
}): PlanSuggestion {
  const owner = ownerKey(input.scope, input.userId);
  return db.transaction((tx) => {
    const pending = tx
      .select({ id: planSuggestions.id })
      .from(planSuggestions)
      .where(
        and(
          eq(planSuggestions.householdId, input.householdId),
          eq(planSuggestions.scope, input.scope),
          eq(planSuggestions.userId, owner),
          eq(planSuggestions.status, "pending")
        )
      )
      .orderBy(asc(planSuggestions.createdAt))
      .all();
    // An assistant asked again and again must not bury the page in cards.
    const retire = pending.slice(0, Math.max(0, pending.length - (MAX_PENDING - 1)));
    if (retire.length > 0) {
      tx.update(planSuggestions)
        .set({ status: "dismissed", resolvedAt: new Date() })
        .where(inArray(planSuggestions.id, retire.map((r) => r.id)))
        .run();
    }

    const row = {
      id: randomUUID(),
      householdId: input.householdId,
      scope: input.scope,
      userId: owner,
      items: JSON.stringify(input.items),
      note: input.note,
      status: "pending",
      createdByUserId: input.createdByUserId,
      source: input.source,
      createdAt: new Date(),
    };
    tx.insert(planSuggestions).values(row).run();
    return tx.select().from(planSuggestions).where(eq(planSuggestions.id, row.id)).get()!;
  });
}

export function getSuggestion(householdId: string, id: string): PlanSuggestion | undefined {
  return db
    .select()
    .from(planSuggestions)
    .where(and(eq(planSuggestions.id, id), eq(planSuggestions.householdId, householdId)))
    .get();
}

export function listPendingSuggestions(
  householdId: string,
  scope: Scope,
  userId: string
): PlanSuggestion[] {
  return db
    .select()
    .from(planSuggestions)
    .where(
      and(
        eq(planSuggestions.householdId, householdId),
        eq(planSuggestions.scope, scope),
        eq(planSuggestions.userId, ownerKey(scope, userId)),
        eq(planSuggestions.status, "pending")
      )
    )
    .orderBy(desc(planSuggestions.createdAt))
    .all();
}

/**
 * Where one suggested meal stands now, since the plan may have moved on:
 *   empty     — nothing planned there; accepting adds it
 *   occupied  — something else is planned (recipes, or a note such as
 *               "Eating out"); accepting replaces it, or joins the recipes
 *   same      — already planned there; nothing to do
 *   past      — the day has gone
 *   gone      — the recipe was deleted, or this calendar can no longer use it
 */
export type ItemState = "empty" | "occupied" | "same" | "past" | "gone";

export interface SuggestionItemView extends SuggestionItem {
  index: number;
  recipeName: string | null;
  state: ItemState;
  /** What is planned in that slot now. */
  current: string[];
  /**
   * What accepting would take out: `current` less anything this suggestion
   * also names for the slot, which stays (see acceptSuggestion).
   */
  replaces: string[];
  /**
   * The slot's note ("Eating out"), when it holds words instead of recipes.
   * Accepting always replaces a note — a slot holds one or the other — so
   * the review page says so before anyone ticks it.
   */
  currentNote: string | null;
}

export interface SuggestionView {
  id: string;
  scope: Scope;
  userId: string;
  note: string | null;
  source: string;
  status: string;
  createdAt: string;
  items: SuggestionItemView[];
}

export function viewSuggestion(s: PlanSuggestion, today: string): SuggestionView {
  const items = parseItems(s.items);
  const ids = [...new Set(items.map((i) => i.recipeId))];
  const usable = new Map(
    (ids.length
      ? db
          .select({
            id: recipes.id,
            name: recipes.name,
            visibility: recipes.visibility,
            ownerUserId: recipes.ownerUserId,
          })
          .from(recipes)
          .where(and(eq(recipes.householdId, s.householdId), inArray(recipes.id, ids)))
          .all()
      : []
    )
      .filter(
        (r) =>
          r.visibility === "shared" || (s.scope === "private" && r.ownerUserId === s.userId)
      )
      .map((r) => [r.id, r.name])
  );

  const nameCache = new Map<string, string>();
  const nameOf = (id: string) => {
    if (!nameCache.has(id)) {
      nameCache.set(
        id,
        db.select({ name: recipes.name }).from(recipes).where(eq(recipes.id, id)).get()?.name ?? "?"
      );
    }
    return nameCache.get(id)!;
  };

  return {
    id: s.id,
    scope: s.scope as Scope,
    userId: s.userId,
    note: s.note,
    source: s.source,
    status: s.status,
    createdAt: s.createdAt.toISOString(),
    // By day and meal, whatever order the assistant gave them in. `index`
    // still points into the stored list, which is what accepting refers to.
    items: items
      .map((item, index) => {
      const entries = getSlotEntries(s.householdId, item.date, s.scope as Scope, s.userId, item.mealType);
      const planned = entries.filter((e) => e.recipeId);
      const currentNote = entries.find(isNoteEntry)?.note ?? null;
      const current = planned.map((e) => nameOf(e.recipeId!));
      const alsoSuggested = new Set(
        items.filter((i) => i.date === item.date && i.mealType === item.mealType).map((i) => i.recipeId)
      );
      const replaces = planned
        .filter((e) => !alsoSuggested.has(e.recipeId!))
        .map((e) => nameOf(e.recipeId!));
      const recipeName = usable.get(item.recipeId) ?? null;
      let state: ItemState;
      if (item.date < today) state = "past";
      else if (!recipeName) state = "gone";
      else if (entries.some((e) => e.recipeId === item.recipeId)) state = "same";
      else state = entries.length === 0 ? "empty" : "occupied";
      return { ...item, index, recipeName, state, current, replaces, currentNote };
      })
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          MEAL_TYPE_LIST.indexOf(a.mealType) - MEAL_TYPE_LIST.indexOf(b.mealType) ||
          a.index - b.index
      ),
  };
}

/**
 * Plans the chosen meals. A suggested meal takes its slot: on a day with
 * something else planned it replaces that, which the review page says before
 * anyone ticks it. Two meals suggested for one slot both go in.
 *
 * Returns how many slots changed. The suggestion is closed either way, so a
 * partly accepted one does not linger with the rest still offered.
 */
export function acceptSuggestion(input: {
  suggestion: PlanSuggestion;
  indices: number[];
  actingUserId: string;
  today: string;
}): number {
  const { suggestion: s } = input;
  const view = viewSuggestion(s, input.today);
  const chosen = view.items.filter(
    (i) => input.indices.includes(i.index) && (i.state === "empty" || i.state === "occupied")
  );

  const bySlot = new Map<string, SuggestionItemView[]>();
  for (const item of chosen) {
    const key = `${item.date}|${item.mealType}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), item]);
  }

  let changed = 0;
  db.transaction(() => {
    for (const items of bySlot.values()) {
      const { date, mealType } = items[0]!;
      // A meal this same suggestion names that is already planned there
      // stays: the suggestion asked for both, not for one to push out the other.
      const keep = view.items.filter(
        (i) => i.state === "same" && i.date === date && i.mealType === mealType
      );
      setPlanEntry({
        householdId: s.householdId,
        date,
        today: input.today,
        scope: s.scope as Scope,
        userId: s.userId,
        mealType,
        recipeIds: [...keep, ...items].map((i) => i.recipeId),
        actingUserId: input.actingUserId,
        action: "plan_suggested",
        notes: `suggested by ${s.source}`,
      });
      changed++;
    }
    db.update(planSuggestions)
      .set({ status: "accepted", resolvedAt: new Date(), resolvedByUserId: input.actingUserId })
      .where(eq(planSuggestions.id, s.id))
      .run();
  });
  return changed;
}

export function dismissSuggestion(s: PlanSuggestion, actingUserId: string) {
  db.update(planSuggestions)
    .set({ status: "dismissed", resolvedAt: new Date(), resolvedByUserId: actingUserId })
    .where(eq(planSuggestions.id, s.id))
    .run();
}
