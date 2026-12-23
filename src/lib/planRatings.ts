import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { recipeCooks, type MealType } from "@/db/schema";
import { myCooksForEntries } from "@/lib/cookLog";
import type { PlanDay, PlannedRecipe } from "@/lib/plan";

/**
 * The viewer's own "How was it?" record for each meal on the plan that has
 * already happened (today included), so the grid can show their stars or
 * offer to ask.
 *
 * Attached here, by the page and GET /api/plan, rather than inside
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

/** The plan grid's view of a planned recipe: a name to show and an id to link to. */
export type GridRecipe = Omit<PlannedRecipeWithCook, "recipe"> & { recipe: { id: string; name: string } };
export interface GridDay extends Omit<PlanDay, "meals"> {
  meals: Record<MealType, Omit<PlanDay["meals"][MealType], "recipes"> & { recipes: GridRecipe[] }>;
}

/**
 * A week with only what the grid draws. getWeekPlan carries each recipe whole,
 * instructions and notes included, which the shopping list and the calendar
 * push need and a browser drawing names does not.
 */
export function forPlanGrid(days: PlanDay[]): GridDay[] {
  return days.map((day) => ({
    ...day,
    meals: Object.fromEntries(
      Object.entries(day.meals).map(([meal, slot]) => [
        meal,
        {
          ...slot,
          recipes: slot.recipes.map((p) => ({ ...p, recipe: { id: p.recipe.id, name: p.recipe.name } })),
        },
      ])
    ) as GridDay["meals"],
  }));
}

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
