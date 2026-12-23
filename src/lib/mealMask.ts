import type { MealType } from "@/db/schema";

/**
 * Which meals a recipe suits, as one small number (breakfast 1, lunch 2,
 * dinner 4). Client-safe.
 *
 * The plan page needs "how many recipes tagged Vegetarian could lunch or
 * dinner pick?", counting a recipe that suits both once. Sending how many
 * recipes carry each tag per combination of meals answers that for any set of
 * ticked meals, without sending the recipes.
 */
const MEAL_BIT: Record<MealType, number> = { breakfast: 1, lunch: 2, dinner: 4 };

export function mealMask(meals: Iterable<MealType>): number {
  let mask = 0;
  for (const meal of meals) mask |= MEAL_BIT[meal];
  return mask;
}

/** A tag, and how many recipes carry it for each combination of meals. */
export interface TagMealCounts {
  name: string;
  /** Keyed by mealMask. */
  byMask: Record<number, number>;
}

/**
 * The tags the ticked meals could draw on, with how many recipes each has.
 * No meal ticked means every meal, as the options panel shows it.
 */
export function tagOptionsFor(tags: TagMealCounts[], meals: MealType[]): { name: string; count: number }[] {
  const wanted = meals.length > 0 ? mealMask(meals) : 7;
  const options: { name: string; count: number }[] = [];
  for (const tag of tags) {
    let count = 0;
    for (const [mask, n] of Object.entries(tag.byMask)) if (Number(mask) & wanted) count += n;
    if (count > 0) options.push({ name: tag.name, count });
  }
  return options;
}
