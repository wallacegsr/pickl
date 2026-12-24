import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, type MealType } from "@/db/schema";
import { nutritionOf, type Nutrition } from "@/lib/nutrition";
import { mayPlan, type PlanDay } from "@/lib/plan";
import type { PlanContext } from "@/lib/planContext";
import { attachMyCooks, type PlannedRecipeWithCook } from "@/lib/planRatings";

/**
 * A week as the plan grid draws it, for one viewer.
 *
 * getWeekPlan carries each recipe whole, instructions and notes included,
 * which the shopping list and the calendar push need and a browser drawing
 * names does not. What is added is the viewer's own: their ratings of meals
 * already eaten, and nutrition unless they have turned it off.
 *
 * The page and GET /api/plan both send this, so the grid looks the same after
 * a refetch as on first load.
 */

export type GridRecipe = Omit<PlannedRecipeWithCook, "recipe"> & {
  /** A name to show and an id to link to. */
  recipe: { id: string; name: string };
  /** Per serving; null when the recipe has none, absent for a viewer who doesn't want it. */
  nutrition?: Nutrition | null;
};

export interface GridDay extends Omit<PlanDay, "meals"> {
  meals: Record<MealType, Omit<PlanDay["meals"][MealType], "recipes"> & { recipes: GridRecipe[] }>;
}

export function planGrid(days: PlanDay[], context: PlanContext, viewerId: string, today: string): GridDay[] {
  const wantsNutrition =
    db.select({ show: users.showPlanNutrition }).from(users).where(eq(users.id, viewerId)).get()?.show ?? true;

  return attachMyCooks(days, viewerId, today).map((day) => ({
    ...day,
    meals: Object.fromEntries(
      Object.entries(day.meals).map(([meal, slot]) => [
        meal,
        {
          ...slot,
          recipes: slot.recipes.map(({ recipe, ...planned }): GridRecipe => ({
            ...planned,
            recipe: { id: recipe.id, name: recipe.name },
            // A recipe that has since gone into someone's stash is still on the
            // plan by name, and its name is all this viewer gets.
            ...(wantsNutrition && { nutrition: mayPlan(recipe, context) ? nutritionOf(recipe) : null }),
          })),
        },
      ])
    ) as GridDay["meals"],
  }));
}
