import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { recipes, type MealType, type Recipe } from "@/db/schema";
import { getRemainingDaysInWeek } from "@/lib/dates";
import {
  dessertSlotFor,
  getRecipePool,
  getSlotEntries,
  getWeekPlan,
  isNoteEntry,
  setPlanEntry,
} from "@/lib/plan";
import { ratingSummaries, ratingWeight, weightedShuffle } from "@/lib/cookLog";
import type { PlanContext } from "@/lib/planContext";
import { applyRecurringMeals, ensureRecurringThrough } from "@/lib/recurring";
import type { SessionUser } from "@/lib/permissions";
import {
  buildSpinFilter,
  noDessertsMessage,
  noMainsMessage,
  type SpinFilterInput,
} from "@/lib/spinFilter";

/**
 * Crunch Time and Weekly Picks, independent of who asked.
 *
 * Moved out of their route handlers so the browser and the API pick meals with
 * the same code: a Home Assistant button that decides dinner should never
 * behave differently from the shake on the Plan page.
 */

interface SpinBase {
  user: SessionUser;
  context: PlanContext;
  /** Today where the person (or household) asking is. */
  today: string;
  mealTypes: MealType[];
  includeDessert: boolean;
  filter: SpinFilterInput;
  /** Extra context for the audit rows, e.g. which API token made the change. */
  auditNotes?: string | null;
}

/**
 * A shuffle that favours what the household liked.
 *
 * Every pick below goes through this rather than a uniform shuffle: a recipe
 * rated 5 comes up about three times as often as an unrated one and a 1 about
 * a quarter as often (see ratingWeight in src/lib/cookLog.ts). Nothing is
 * ruled out by its rating — the shake is for variety, and a recipe someone
 * disliked once still deserves the occasional second chance. Unrated recipes
 * weigh the same as a middling 3, so a jar nobody rates shakes exactly as it
 * always did.
 */
function byRating<T extends { id: string }>(householdId: string, pool: T[]): T[] {
  const summaries = ratingSummaries(householdId, pool.map((r) => r.id));
  return weightedShuffle(pool, (r) => ratingWeight(summaries.get(r.id)));
}

/**
 * A slot Crunch Time would replace. `note` is set when the slot holds words
 * ("Eating out") instead of recipes; `currentRecipes` is then empty.
 */
export interface SpinConflict {
  mealType: MealType;
  currentRecipes: Recipe[];
  note: string | null;
}

export type SpinTodayResult =
  | { kind: "conflict"; conflicts: SpinConflict[] }
  | {
      kind: "done";
      date: string;
      results: { mealType: MealType; recipe: { id: string; name: string } | null }[];
      note: string | null;
    };

/** Picks today's meals. Without `force`, a slot that already holds anything is a conflict. */
export function spinToday(input: SpinBase & { force: boolean }): SpinTodayResult {
  const { householdId, scope, userId } = input.context;
  const { today, mealTypes } = input;

  // Applied to desserts as well as mains. A tag filter is often a dietary one,
  // and a Vegetarian spin that adds a dessert nobody checked is not one.
  const spin = buildSpinFilter(input.user, householdId, input.filter);
  applyRecurringMeals({ householdId });

  if (!input.force) {
    // A slot can hold several recipes, so a conflict names all of them.
    const conflicts: SpinConflict[] = [];
    for (const mealType of mealTypes) {
      // Any recipe in the slot makes it a conflict; a slot with a main and a
      // dessert is just as 'already planned' as one with a single meal. So
      // does a note: "Eating out" is a plan, and shaking over it unasked
      // would quietly book a dinner nobody is home to cook.
      const entries = getSlotEntries(householdId, today, scope, userId, mealType);
      const existingIds = entries
        .map((e) => e.recipeId)
        .filter((id): id is string => Boolean(id));
      const note = entries.find(isNoteEntry)?.note ?? null;
      if (existingIds.length > 0 || note) {
        const current = existingIds.length
          ? db
              .select()
              .from(recipes)
              .where(and(eq(recipes.householdId, householdId), inArray(recipes.id, existingIds)))
              .all()
          : [];
        conflicts.push({ mealType, currentRecipes: current, note });
      }
    }
    if (conflicts.length > 0) return { kind: "conflict", conflicts };
  }

  const weekPlan = getWeekPlan(householdId, today, scope, userId);
  const results: { mealType: MealType; recipe: { id: string; name: string } | null }[] = [];
  const errors: string[] = [];

  // Where a dessert goes, if one was asked for.
  const dessertSlot = input.includeDessert ? dessertSlotFor(mealTypes) : null;

  // One transaction, so a failure partway leaves tonight as it was rather than
  // a new lunch beside the old dinner.
  db.transaction(() => {
    for (const mealType of mealTypes) {
      // "main" so shaking for dinner never proposes cake.
      const pool = getRecipePool(householdId, scope, userId, mealType, "main", spin.filter);
      if (pool.length === 0) {
        errors.push(noMainsMessage(mealType, spin));
        results.push({ mealType, recipe: null });
        continue;
      }

      const usedThisWeek = new Set(
        weekPlan
          .filter((d) => d.date !== today)
          .flatMap((d) => d.meals[mealType].recipes.map((r) => r.recipe.id))
      );
      const unused = pool.filter((r) => !usedThisWeek.has(r.id));
      const picked = byRating(householdId, unused.length > 0 ? unused : pool)[0];
      const recipeIds = [picked.id];

      if (mealType === dessertSlot) {
        const dessertPool = getRecipePool(householdId, scope, userId, mealType, "dessert", spin.filter);
        if (dessertPool.length === 0) {
          errors.push(noDessertsMessage(spin));
        } else {
          // Second in the slot, so the main keeps position 0 and the dessert
          // reads as following it.
          recipeIds.push(byRating(householdId, dessertPool)[0].id);
        }
      }

      setPlanEntry({
        householdId,
        today,
        date: today,
        scope,
        userId,
        mealType,
        recipeIds,
        actingUserId: input.user.id,
        action: "spin_today",
        notes: input.auditNotes ?? null,
      });

      results.push({ mealType, recipe: { id: picked.id, name: picked.name } });
    }
  });

  return { kind: "done", date: today, results, note: errors.length > 0 ? errors.join(" ") : null };
}

export interface SpinWeekResult {
  filledDates: { mealType: MealType; date: string }[];
  unfilledCount: number;
  note: string | null;
}

/**
 * Fills the rest of this week, today included, or the whole of the later week
 * holding `weekOf`. Without `overwriteExisting` only empty slots are filled.
 */
export function spinWeek(input: SpinBase & { overwriteExisting: boolean; weekOf?: string }): SpinWeekResult {
  const { householdId, scope, userId } = input.context;
  const { today, mealTypes } = input;

  // Same filter for mains and desserts; see spinToday for why.
  const spin = buildSpinFilter(input.user, householdId, input.filter);
  const remainingDays = getRemainingDaysInWeek(today, input.weekOf);
  // Repeating meals first, so the shake fills around them rather than taking
  // their slot because the hourly pass has not run since the rule was made.
  applyRecurringMeals({ householdId });
  const lastDay = remainingDays.at(-1);
  if (lastDay) ensureRecurringThrough(householdId, lastDay.date);

  const filledDates: { mealType: MealType; date: string }[] = [];
  let unfilledCount = 0;
  const notes: string[] = [];

  const dessertSlot = input.includeDessert ? dessertSlotFor(mealTypes) : null;

  // One transaction: a week half shaken is worse than one not shaken at all.
  db.transaction(() => {
    for (const mealType of mealTypes) {
      const daysToFill = remainingDays.filter((day) => {
        const entries = getSlotEntries(householdId, day.date, scope, userId, mealType);
        // A repeating meal is never replaced by a shake, even one told to
        // overwrite: "Pizza on Fridays" is a standing decision, and re-rolling
        // the week is not a request to undo it. Changing it by hand still works.
        if (entries.some((e) => e.recurringId)) return false;
        // Nor is a note, for the same reason: "At Grandma's" says nobody is
        // cooking, and re-rolling the week does not change where you'll be.
        if (entries.some(isNoteEntry)) return false;
        if (input.overwriteExisting) return true;
        // 'Filled' means the slot holds at least one recipe. Without
        // overwriteExisting a spin only fills empty slots, so a hand-built
        // two-recipe dinner is never quietly replaced.
        return entries.length === 0;
      });

      // Ordered once for the whole week, heavier-rated first more often, then
      // dealt out a recipe per day so the week still has no repeats.
      const pool = byRating(
        householdId,
        getRecipePool(householdId, scope, userId, mealType, "main", spin.filter)
      );
      // Reshuffled per day below, so a week of desserts is not one repeated pick.
      const dessertPool =
        mealType === dessertSlot
          ? getRecipePool(householdId, scope, userId, mealType, "dessert", spin.filter)
          : [];
      if (mealType === dessertSlot && dessertPool.length === 0) {
        notes.push(noDessertsMessage(spin));
      }
      if (pool.length === 0 && daysToFill.length > 0) {
        notes.push(noMainsMessage(mealType, spin));
        unfilledCount += daysToFill.length;
        continue;
      }

      daysToFill.forEach((day, index) => {
        const recipe = pool[index];
        if (!recipe) {
          unfilledCount++;
          return;
        }

        setPlanEntry({
          householdId,
          today,
          date: day.date,
          scope,
          userId,
          mealType,
          recipeIds:
            dessertPool.length > 0 ? [recipe.id, byRating(householdId, dessertPool)[0].id] : [recipe.id],
          actingUserId: input.user.id,
          action: "spin_week",
          notes: input.auditNotes ?? null,
        });

        filledDates.push({ mealType, date: day.date });
      });

      if (pool.length > 0 && pool.length < daysToFill.length) {
        notes.push(
          `Not enough distinct ${mealType} recipes for all remaining days — some day(s) were left unplanned.`
        );
      }
    }
  });

  return { filledDates, unfilledCount, note: notes.length > 0 ? notes.join(" ") : null };
}
