import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { recipeCooks } from "@/db/schema";
import { myCooksForEntries } from "@/lib/cookLog";
import type { PlanDay, PlannedRecipe } from "@/lib/plan";

/**
 * The viewer's own "How was it?" record for each meal on the plan that has
 * already happened (today included), so the grid can show their stars or
 * offer to ask.
 *
 * Attached here, for the grid (src/lib/planGrid.ts), rather than inside
 * getWeekPlan: the shopping list, the shake and the calendar push all read
 * getWeekPlan, and none of them has a viewer, or any business with one
 * person's ratings.
 */

export interface MyCookView {
  id: string;
  rating: number | null;
  /**
   * Carried so editing a rating from the grid keeps the note written with
   * it: the rating sheet saves both fields, and without the note here it
   * would save an empty one over it.
   */
  note: string | null;
}

/**
 * `myCook` is null for a past or today's meal the viewer has not recorded,
 * and absent for a future one, which cannot be rated yet.
 */
export type PlannedRecipeWithCook = PlannedRecipe & { myCook?: MyCookView | null };

export function attachMyCooks(days: PlanDay[], viewerId: string, today: string): PlanDay[] {
  const entryIds = days
    .filter((d) => d.date <= today)
    .flatMap((d) => Object.values(d.meals).flatMap((slot) => slot.recipes.map((r) => r.entryId)));
  const mine = myCooksForEntries(viewerId, entryIds);

  // The notes, for the records that exist. One small query, and only for the
  // handful of meals this week the viewer has actually recorded.
  const cookIds = [...mine.values()].map((c) => c.id);
  const notes = new Map(
    cookIds.length
      ? db
          .select({ id: recipeCooks.id, note: recipeCooks.note })
          .from(recipeCooks)
          .where(inArray(recipeCooks.id, cookIds))
          .all()
          .map((r) => [r.id, r.note] as const)
      : []
  );

  return days.map((day) => {
    if (day.date > today) return day;
    const meals = { ...day.meals };
    for (const key of Object.keys(meals) as (keyof typeof meals)[]) {
      const slot = meals[key];
      meals[key] = {
        ...slot,
        recipes: slot.recipes.map((planned): PlannedRecipeWithCook => {
          const cook = mine.get(planned.entryId);
          return {
            ...planned,
            myCook: cook ? { id: cook.id, rating: cook.rating, note: notes.get(cook.id) ?? null } : null,
          };
        }),
      };
    }
    return { ...day, meals };
  });
}
