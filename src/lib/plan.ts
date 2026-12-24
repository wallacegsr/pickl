import { randomUUID } from "node:crypto";
import { and, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  isDessertRecipe,
  parseRecipeMealTypes,
  planEntries,
  recipes,
  type Recipe,
  type MealType,
  type Scope,
} from "@/db/schema";
import { getWeekDays, type WeekDay } from "@/lib/dates";
import { logAuditEntry, type AuditAction } from "@/lib/audit";
import { getTagsForRecipes } from "@/lib/tags";
import { tagKey } from "@/lib/tagNames";
import { coverPhotoIds } from "@/lib/recipeImages";
import { byName } from "@/lib/nameOrder";
import { MAX_PLAN_NOTE_LENGTH, normalizePlanNote } from "@/lib/planSlots";

export const MEAL_TYPE_LIST: MealType[] = ["breakfast", "lunch", "dinner"];

/** The scoping key stored in plan_entries.userId: '' for shared, the owner's id for private. */
export function ownerKey(scope: Scope, userId?: string | null): string {
  return scope === "private" ? userId ?? "" : "";
}

/** One recipe planned into a slot. A slot can hold several. */
export interface PlannedRecipe {
  entryId: string;
  recipe: Recipe;
  position: number;
  /**
   * Computed here rather than in the browser so the grid does not have to
   * re-parse the comma-separated meal types on every render, and so the rule
   * for what counts as a dessert lives in one place.
   */
  isDessert: boolean;
  /** Placed by a repeating-meal rule (src/lib/recurring.ts), and still where it put it. */
  recurring: boolean;
  /**
   * The recipe's first photo, for the small thumbnail beside its name on the
   * grid. Null when it has none; the grid then shows nothing in its place.
   */
  coverPhotoId: string | null;
}

/**
 * Words instead of a recipe: "Eating out", "Leftovers", "At Grandma's".
 *
 * Stored as a plan_entries row with no recipe (see the schema). A slot holds
 * EITHER recipes OR one note, never both — setPlanEntry keeps it so — because
 * "Leftovers + Lasagne" has no sensible meaning for the shopping list, the
 * shake or a calendar event, and the two would each have to guess.
 */
export interface PlanSlotNote {
  entryId: string;
  text: string;
}

// The note rules live in a client-safe module so the slot picker applies the
// same length and trimming as this file does.
export { MAX_PLAN_NOTE_LENGTH, normalizePlanNote };

/** A row that is a note rather than a recipe. */
export function isNoteEntry(entry: { recipeId: string | null; note: string | null }): boolean {
  return !entry.recipeId && entry.note !== null && entry.note !== "";
}

export interface PlanMealSlot {
  mealType: MealType;
  /**
   * Every recipe planned for this slot, in `position` order — a main and a
   * dessert, or two mains for a household cooking around an intolerance.
   *
   * This was `recipe: Recipe | null`, one per slot, enforced by a unique index
   * on (date, scope, userId, mealType). Anything reading a slot has to cope
   * with none, one, or several; an empty array is the "Empty jar" case that
   * `null` used to represent.
   */
  recipes: PlannedRecipe[];
  /**
   * Set when the slot holds words instead of recipes; `recipes` is then
   * empty. A slot with a note is planned, not empty: Weekly Picks, repeating
   * meals, copy-week and templates all leave it alone.
   */
  note: PlanSlotNote | null;
}

export interface PlanDay {
  date: string;
  dayOfWeek: string;
  meals: Record<MealType, PlanMealSlot>;
}

/** Fisher-Yates shuffle, returns a new array. */
export function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Which slot a shaken dessert joins.
 *
 * A dessert is not a slot, so ticking "Dessert" has to mean something in terms
 * of the meals that ARE ticked. It follows the last meal of the day among
 * them — dinner if dinner was ticked, otherwise lunch, otherwise breakfast —
 * because that is what a dessert follows in practice.
 *
 * The alternative, adding one to every ticked meal, is defensible but produces
 * three desserts for a whole-day shake, which is not what anyone means by
 * ticking the box once.
 */
export function dessertSlotFor(mealTypes: MealType[]): MealType | null {
  for (const candidate of ["dinner", "lunch", "breakfast"] as const) {
    if (mealTypes.includes(candidate)) return candidate;
  }
  return null;
}

/** All recipes, unfiltered (used for admin management views). */
export function getAllRecipes(householdId: string): Recipe[] {
  return db.select().from(recipes).where(eq(recipes.householdId, householdId)).all();
}

/**
 * The eligible recipe pool for a given calendar (scope) + meal type:
 *  - shared calendar => shared recipes only
 *  - private calendar => shared recipes + that user's own private recipes
 * A recipe tagged "any" is eligible for every meal.
 *
 * Desserts are included by default, because a dessert is planned into an
 * ordinary slot alongside the main and the slot editor has to offer it. The
 * spin routes pass `course` to narrow that: "main" so shaking for dinner never
 * proposes cake, "dessert" so shaking for dessert proposes nothing else.
 */
/**
 * Narrows a recipe pool beyond meal type — what the spin controls' tag and
 * favorites filters send.
 *
 * Every field is optional and an absent one filters nothing, so callers that
 * pass no filter (the manual slot editor) see exactly the pool they always did.
 */
export interface RecipePoolFilter {
  /** Tag names a recipe must carry. Matched case-insensitively, as tags are. */
  tags?: string[];
  /**
   * "all" (the default): every listed tag. "any": at least one.
   *
   * All is the default because the two ways of getting it wrong are not equal.
   * Too narrow, and the spin says nothing matches — which a person sees and
   * can fix. Too broad, and "Vegetarian + Gluten-free" quietly serves a meal
   * that is only one of the two to someone who cannot eat the other.
   */
  tagMatch?: "any" | "all";
  /**
   * Only recipes in this set — the spinner's favorites. Passed as ids rather
   * than as a user so this module does not need to know how favorites are
   * stored.
   */
  onlyIds?: Set<string>;
}

/**
 * Which recipes a calendar may plan: the shared ones, and on a private
 * calendar that person's own as well. The rule in one place, as SQL.
 */
export function plannableRecipes(householdId: string, scope: Scope, userId: string): SQL {
  const visible =
    scope === "private"
      ? or(
          eq(recipes.visibility, "shared"),
          and(eq(recipes.visibility, "private"), eq(recipes.ownerUserId, userId))
        )
      : eq(recipes.visibility, "shared");
  return and(eq(recipes.householdId, householdId), visible)!;
}

/** The same rule, asked of a recipe of this household already in hand. */
export function mayPlan(
  recipe: Pick<Recipe, "visibility" | "ownerUserId">,
  calendar: { scope: Scope; userId: string }
): boolean {
  if (recipe.visibility === "shared") return true;
  return calendar.scope === "private" && recipe.visibility === "private" && recipe.ownerUserId === calendar.userId;
}

export function getRecipePool(
  householdId: string,
  scope: Scope,
  userId: string,
  mealType: MealType,
  course: "any" | "main" | "dessert" = "any",
  filter: RecipePoolFilter = {}
): Recipe[] {
  const all = db
    .select()
    .from(recipes)
    .where(plannableRecipes(householdId, scope, userId))
    .all();
  const pool = all.filter((r) => {
    const isDessert = isDessertRecipe(r);
    if (course === "dessert") {
      // A dessert is eligible for whatever slot it is being planned into, so
      // the meal tags are not consulted here — only that it is a dessert.
      return isDessert;
    }
    if (course === "main" && isDessert) return false;

    const tags = parseRecipeMealTypes(r.mealType);
    return tags.includes(mealType) || tags.includes("any");
  });

  const filtered = applyPoolFilter(householdId, pool, filter);
  // Alphabetical by name, so anything listing the pool is browsable.
  return filtered.sort(byName);
}

function applyPoolFilter(
  householdId: string,
  pool: Recipe[],
  filter: RecipePoolFilter
): Recipe[] {
  let result = pool;

  if (filter.onlyIds) {
    const only = filter.onlyIds;
    result = result.filter((r) => only.has(r.id));
  }

  const wanted = [...new Set((filter.tags ?? []).map(tagKey).filter(Boolean))];
  if (wanted.length > 0 && result.length > 0) {
    // One query for the whole pool, never one per recipe.
    const byRecipe = getTagsForRecipes(
      householdId,
      result.map((r) => r.id)
    );
    const matchAll = (filter.tagMatch ?? "all") === "all";
    result = result.filter((r) => {
      const has = new Set((byRecipe.get(r.id) ?? []).map(tagKey));
      return matchAll ? wanted.every((t) => has.has(t)) : wanted.some((t) => has.has(t));
    });
  }

  return result;
}

function emptyMeals(): Record<MealType, PlanMealSlot> {
  return {
    breakfast: { mealType: "breakfast", recipes: [], note: null },
    lunch: { mealType: "lunch", recipes: [], note: null },
    dinner: { mealType: "dinner", recipes: [], note: null },
  };
}

/** Fetches the full Sun-Sat week for a given calendar (scope + owner). */
export function getWeekPlan(
  householdId: string,
  referenceDate: string,
  scope: Scope,
  userId: string
): PlanDay[] {
  return getPlanDays(householdId, getWeekDays(referenceDate), scope, userId);
}

/** The same for any run of days: a shopping list's needn't be a week. */
export function getPlanDays(
  householdId: string,
  planDays: WeekDay[],
  scope: Scope,
  userId: string
): PlanDay[] {
  const dates = planDays.map((d) => d.date);
  const owner = ownerKey(scope, userId);

  const entries = db
    .select()
    .from(planEntries)
    .where(
      and(
        eq(planEntries.householdId, householdId),
        inArray(planEntries.date, dates),
        eq(planEntries.scope, scope),
        eq(planEntries.userId, owner)
      )
    )
    .all();

  const recipeIds = entries
    .map((e) => e.recipeId)
    .filter((id): id is string => Boolean(id));

  const recipeMap = new Map<string, Recipe>();
  if (recipeIds.length > 0) {
    // The ids came from household-scoped entries, so this is belt-and-braces
    // — but it costs one predicate and means the query is safe to read in
    // isolation rather than only in the light of the one above.
    const foundRecipes = db
      .select()
      .from(recipes)
      .where(
        and(eq(recipes.householdId, householdId), inArray(recipes.id, recipeIds))
      )
      .all();
    for (const r of foundRecipes) recipeMap.set(r.id, r);
  }
  // One query for the thumbnails. The shopping list and the shake read this
  // too and ignore it; a week is a couple of dozen ids at most and a month's
  // list a hundred, so the cost of not having a second variant of this
  // function is one small lookup.
  const covers = coverPhotoIds([...recipeMap.keys()]);

  const byDate = new Map<string, typeof entries>();
  for (const e of entries) {
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }

  return planDays.map((day) => {
    const meals = emptyMeals();
    for (const e of byDate.get(day.date) ?? []) {
      const mealType = e.mealType as MealType;
      if (!(mealType in meals)) continue;
      if (isNoteEntry(e)) {
        // setPlanEntry keeps a slot to one note and no recipes alongside it;
        // if an older or hand-edited row breaks that, the first note wins and
        // any recipes still show, rather than anything silently vanishing.
        meals[mealType].note ??= { entryId: e.id, text: e.note! };
        continue;
      }
      // A row whose recipe has been deleted is skipped rather than shown as a
      // blank. It cannot normally exist — recipeId cascades — but a row
      // written before that cascade existed still can.
      const recipe = e.recipeId ? recipeMap.get(e.recipeId) : undefined;
      if (!recipe) continue;
      meals[mealType].recipes.push({
        entryId: e.id,
        recipe,
        position: e.position,
        isDessert: isDessertRecipe(recipe),
        recurring: Boolean(e.recurringId),
        coverPhotoId: covers.get(recipe.id) ?? null,
      });
    }
    // Stable order within each slot. SQLite makes no promise about row order
    // without an ORDER BY, so without this the main and the dessert could
    // swap places between two identical page loads.
    for (const slot of Object.values(meals)) {
      slot.recipes.sort(
        (a, b) => a.position - b.position || a.recipe.name.localeCompare(b.recipe.name)
      );
    }
    return { date: day.date, dayOfWeek: day.dayOfWeek, meals };
  });
}

/**
 * Every row in one slot, in `position` order.
 *
 * Replaces a `getPlanEntry` that returned a single row and could do so safely
 * only while the unique index guaranteed there was at most one. Callers that
 * want "is anything planned here?" should check `.length`.
 */
export function getSlotEntries(
  householdId: string,
  date: string,
  scope: Scope,
  userId: string,
  mealType: MealType
) {
  const owner = ownerKey(scope, userId);
  return db
    .select()
    .from(planEntries)
    .where(
      and(
        eq(planEntries.householdId, householdId),
        eq(planEntries.date, date),
        eq(planEntries.scope, scope),
        eq(planEntries.userId, owner),
        eq(planEntries.mealType, mealType)
      )
    )
    .orderBy(planEntries.position)
    .all();
}

export interface SetPlanEntryInput {
  /** Required, so the compiler finds any write that forgot to scope itself. */
  householdId: string;
  date: string;
  /**
   * Today for the person making the change (see src/lib/viewerToday.ts).
   * Days before it are history and refused.
   */
  today: string;
  scope: Scope;
  userId: string; // owner of the calendar (private) — ignored for shared
  mealType: MealType;
  /**
   * The recipes this slot should contain afterwards, in display order.
   *
   * This is a whole-slot statement rather than a single recipe: an empty array
   * clears the slot, one entry is the old behaviour, several is the new one.
   * Expressing it this way keeps one write path — the alternative, separate
   * add/remove calls, would have each needed its own audit and calendar
   * fan-out, and the two could drift.
   */
  recipeIds: string[];
  /**
   * Words instead of recipes ("Eating out"). A non-empty note makes the slot
   * that note and nothing else: `recipeIds` is ignored and every recipe in
   * the slot is removed. Absent, null or blank, the slot is reconciled to
   * `recipeIds` as always — which also removes any note, so setting recipes
   * on a noted slot replaces the note.
   */
  note?: string | null;
  actingUserId: string; // who is making this change, for audit + createdByUserId
  action: AuditAction;
  /** Extra context for the audit rows. Not to be confused with `note`. */
  notes?: string | null;
}

/**
 * The last date each recipe was planned, from the calendars this viewer may
 * see: the household's, plus their own private plan. Someone else's private
 * plan is not evidence they get to read, even as a date.
 */
export function lastPlannedByRecipe(
  householdId: string,
  scope: Scope,
  userId: string
): Map<string, string> {
  const rows = db
    .select({
      recipeId: planEntries.recipeId,
      last: sql<string>`max(${planEntries.date})`,
    })
    .from(planEntries)
    .where(
      and(
        eq(planEntries.householdId, householdId),
        or(
          eq(planEntries.scope, "shared"),
          and(eq(planEntries.scope, "private"), eq(planEntries.userId, ownerKey(scope, userId)))
        )
      )
    )
    .groupBy(planEntries.recipeId)
    .all();
  const map = new Map<string, string>();
  for (const row of rows) if (row.recipeId && row.last) map.set(row.recipeId, row.last);
  return map;
}

/**
 * The single write path for plan_entries. Reconciles a slot to the requested
 * set of recipes and always records audit rows, so this must be used by every
 * route that touches plan_entries (manual edits, spins). A slot ends up
 * holding either `recipeIds` or, when `note` is given, that one note — never
 * both.
 *
 * Reconciling rather than deleting-and-reinserting is deliberate: a recipe
 * that stays in the slot keeps its row, and therefore keeps the calendar event
 * link and shopping-list state hanging off that row. Clearing the slot and
 * rewriting it would orphan the external events and silently lose every
 * ticked-off ingredient on days where nothing actually changed.
 *
 * One transaction: the rows removed, the rows added and the audit rows that
 * describe them all land, or none do. A caller filling several slots wraps
 * them in its own; better-sqlite3 nests the inner one as a savepoint.
 */
export function setPlanEntry(input: SetPlanEntryInput) {
  // Every write path checks this before calling; this is the backstop, so a
  // new caller can't quietly rewrite a day the reports already count.
  if (input.date < input.today) {
    throw new Error(`Refusing to change a past day's plan (${input.date}).`);
  }
  db.transaction(() => reconcileSlot(input));

  // Push to every external calendar this write belongs in, AFTER the DB
  // write has committed and detached from this request.
  //
  // For a private entry that is at most one target (its owner's). For a
  // shared/household entry it FANS OUT to every user who mirrors the
  // household plan into a calendar of their own — there is no single
  // shared calendar any more.
  //
  // This is deliberately fire-and-forget: a calendar outage must never
  // make spinning or editing a meal fail, and must never delay the
  // response. Failures are recorded per target in
  // calendar_targets.lastSyncError and repaired via that target's "Sync
  // now" button in Preferences → Calendars. The dynamic import keeps the
  // plan <-> calendar module graph acyclic.
  import("@/lib/calendar/sync")
    .then(({ schedulePlanSlotPush }) =>
      // The whole slot is pushed, not one recipe: the sync side has to add
      // events for what arrived, update what stayed and delete what left, and
      // it can only work that out from the finished state of the slot.
      schedulePlanSlotPush({
        householdId: input.householdId,
        scope: input.scope,
        userId: ownerKey(input.scope, input.userId),
        date: input.date,
        mealType: input.mealType,
      })
    )
    .catch((err) => {
      console.error("[calendar] could not schedule push:", err);
    });

  return getSlotEntries(
    input.householdId,
    input.date,
    input.scope,
    input.userId,
    input.mealType
  );
}

/** The rows and audit entries of one setPlanEntry call; see there. */
function reconcileSlot(input: SetPlanEntryInput) {
  const owner = ownerKey(input.scope, input.userId);
  const existing = getSlotEntries(
    input.householdId,
    input.date,
    input.scope,
    input.userId,
    input.mealType
  );

  const auditBase = {
    userId: input.actingUserId,
    action: input.action,
    scope: input.scope,
    targetUserId: input.scope === "private" ? owner : null,
    date: input.date,
    mealType: input.mealType,
    notes: input.notes ?? null,
  };
  /** The caller's context, then what happened to the note. */
  const withNoteText = (text: string) => (input.notes ? `${input.notes} — ${text}` : text);

  const note = normalizePlanNote(input.note);
  if (note !== null) {
    // The slot becomes this note and nothing else. An existing note row is
    // reused rather than replaced, for the same reason recipe rows are
    // reconciled below: its calendar event link hangs off the row id, and
    // rewording "Eating out" to "Eating out (Thai)" should update that event,
    // not delete it and make another.
    const keep = existing.find(isNoteEntry);
    const removed = existing.filter((e) => e !== keep);
    for (const row of removed) {
      db.delete(planEntries).where(eq(planEntries.id, row.id)).run();
    }
    if (keep) {
      if (keep.note !== note || keep.position !== 0) {
        db.update(planEntries)
          .set({ note, position: 0, createdByUserId: input.actingUserId, updatedAt: new Date() })
          .where(eq(planEntries.id, keep.id))
          .run();
      }
    } else {
      db.insert(planEntries)
        .values({
          id: randomUUID(),
          householdId: input.householdId,
          date: input.date,
          scope: input.scope,
          userId: owner,
          mealType: input.mealType,
          recipeId: null,
          note,
          position: 0,
          createdByUserId: input.actingUserId,
        })
        .run();
    }

    // One row per recipe that left, then one for the note itself. A note
    // replacing a single recipe reads best as one row, so that pair is
    // folded together the way a one-for-one recipe swap is below.
    const removedRecipes = removed.filter((e) => e.recipeId);
    const noteChanged = !keep || keep.note !== note;
    if (noteChanged && removedRecipes.length === 1) {
      logAuditEntry({
        ...auditBase,
        oldRecipeId: removedRecipes[0]!.recipeId,
        newRecipeId: null,
        notes: withNoteText(`Note: ${note}`),
      });
    } else {
      for (const row of removedRecipes) {
        logAuditEntry({ ...auditBase, oldRecipeId: row.recipeId, newRecipeId: null });
      }
      if (noteChanged) {
        logAuditEntry({
          ...auditBase,
          oldRecipeId: null,
          newRecipeId: null,
          notes: withNoteText(`Note: ${note}`),
        });
      }
    }
  } else {
    // Duplicates would violate the unique index; the last one wins, which
    // matches what picking the same recipe twice in the editor should mean.
    const wanted = [...new Set(input.recipeIds)];
    const existingByRecipe = new Map(
      existing.filter((e) => e.recipeId).map((e) => [e.recipeId as string, e])
    );

    // Everything not wanted goes, including a note: a slot holds recipes or
    // a note, never both, so planning a recipe over "Eating out" replaces it.
    const removed = existing.filter(
      (e) => !e.recipeId || !wanted.includes(e.recipeId)
    );
    for (const row of removed) {
      db.delete(planEntries).where(eq(planEntries.id, row.id)).run();
    }

    wanted.forEach((recipeId, index) => {
      const current = existingByRecipe.get(recipeId);
      if (current) {
        // Already here — only its place in the order can have changed.
        if (current.position !== index) {
          db.update(planEntries)
            .set({ position: index, updatedAt: new Date() })
            .where(eq(planEntries.id, current.id))
            .run();
        }
        return;
      }
      db.insert(planEntries)
        .values({
          id: randomUUID(),
          householdId: input.householdId,
          date: input.date,
          scope: input.scope,
          userId: owner,
          mealType: input.mealType,
          recipeId,
          position: index,
          createdByUserId: input.actingUserId,
        })
        .run();
    });

    // One audit row per recipe that actually entered or left the slot, so the
    // log still reads as a sequence of changes rather than one opaque "slot was
    // rewritten". A reorder alone is not a change worth logging.
    const added = wanted.filter((id) => !existingByRecipe.has(id));
    const removedRecipes = removed.filter((e) => e.recipeId);
    // A note that left is logged with its words, since it has no recipe to
    // name. A row with neither (written before recipes cascaded) goes quietly:
    // there is nothing to say about it.
    for (const row of removed.filter(isNoteEntry)) {
      logAuditEntry({
        ...auditBase,
        oldRecipeId: null,
        newRecipeId: null,
        notes: withNoteText(`Note removed: ${row.note}`),
      });
    }

    // A one-out-one-in slot is the common case and reads best as a replacement,
    // which is also exactly what the log recorded before slots could hold more
    // than one recipe.
    if (removedRecipes.length === 1 && added.length === 1) {
      logAuditEntry({
        ...auditBase,
        oldRecipeId: removedRecipes[0]!.recipeId ?? null,
        newRecipeId: added[0]!,
      });
    } else {
      for (const row of removedRecipes) {
        logAuditEntry({ ...auditBase, oldRecipeId: row.recipeId ?? null, newRecipeId: null });
      }
      for (const recipeId of added) {
        logAuditEntry({ ...auditBase, oldRecipeId: null, newRecipeId: recipeId });
      }
    }
  }
}
