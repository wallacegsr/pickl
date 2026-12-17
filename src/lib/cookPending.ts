import { and, desc, eq, gte, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { planEntries, recipeCooks, recipes, type MealType } from "@/db/schema";
import { ownerKey } from "@/lib/plan";
import type { PlanContext } from "@/lib/planContext";
import { MEAL_ORDER, addDays } from "@/lib/mealTimes";

/**
 * "How was last night?" — recent planned meals the viewer hasn't said
 * anything about yet, for the dashboard's gentle nudge to rate them.
 *
 * Deliberately narrow:
 *  - only the last few days BEFORE today. Today's meals may not have been
 *    cooked yet, and a week-old dinner is not something anyone remembers
 *    well enough to rate; asking about it is nagging.
 *  - only meals the viewer has not recorded. "Recorded" is any cook record by
 *    this viewer for that plan entry, rated or not, so ticking "we made it"
 *    without stars also stops the asking.
 *  - only a handful, newest first. The widget shows one; the rest are there
 *    so that dismissing one can surface the next without another request.
 *
 * Visibility is the caller's calendar check (resolvePlanContext, read) plus
 * the recipe rule here: a recipe the viewer cannot read — another member's
 * Secret Stash recipe on a shared plan — is never named.
 */

/** Days back to look, not counting today. */
export const PENDING_DAYS = 3;
/** The most the endpoint returns. */
export const PENDING_LIMIT = 3;

export interface PendingCook {
  planEntryId: string;
  recipeId: string;
  recipeName: string;
  date: string;
  mealType: MealType;
}

export function pendingCooks(opts: {
  viewerId: string;
  calendar: PlanContext;
  today: string;
}): PendingCook[] {
  const { viewerId, calendar, today } = opts;
  const from = addDays(today, -PENDING_DAYS);

  const rows = db
    .select({
      planEntryId: planEntries.id,
      recipeId: recipes.id,
      recipeName: recipes.name,
      date: planEntries.date,
      mealType: planEntries.mealType,
      position: planEntries.position,
    })
    .from(planEntries)
    .innerJoin(recipes, eq(recipes.id, planEntries.recipeId))
    // An anti-join on the viewer's own records: only entries with none.
    .leftJoin(
      recipeCooks,
      and(eq(recipeCooks.planEntryId, planEntries.id), eq(recipeCooks.userId, viewerId))
    )
    .where(
      and(
        eq(planEntries.householdId, calendar.householdId),
        eq(planEntries.scope, calendar.scope),
        eq(planEntries.userId, ownerKey(calendar.scope, calendar.userId)),
        gte(planEntries.date, from),
        lt(planEntries.date, today),
        isNotNull(planEntries.recipeId),
        eq(recipes.householdId, calendar.householdId),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, viewerId)),
        // ...the left join found no record of theirs.
        isNull(recipeCooks.id)
      )
    )
    .orderBy(desc(planEntries.date))
    .all();

  // Newest first: later day, then later meal (dinner before lunch), then the
  // slot's own order (the main before the dessert). Sorted here because meal
  // order is not alphabetical.
  return rows
    .map((r) => ({ ...r, mealType: r.mealType as MealType }))
    .filter((r) => MEAL_ORDER.includes(r.mealType))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        MEAL_ORDER.indexOf(b.mealType) - MEAL_ORDER.indexOf(a.mealType) ||
        a.position - b.position
    )
    .slice(0, PENDING_LIMIT)
    .map(({ planEntryId, recipeId, recipeName, date, mealType }) => ({
      planEntryId,
      recipeId,
      recipeName,
      date,
      mealType,
    }));
}
