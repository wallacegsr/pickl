import type { MealType } from "@/db/schema";
import { MEAL_TYPE_LIST, type PlanDay } from "@/lib/plan";

/**
 * A day's slot notes ("Eating out") for /api/v1, as `{ breakfast, lunch,
 * dinner }` with null where a slot has no note.
 *
 * Kept beside `meals` rather than inside it: `meals[slot]` has always been a
 * list of recipes, and an API client iterating it should never meet an item
 * that has no id or url. A slot with a note has an empty `meals` list and its
 * words here; the top-level `breakfast`/`lunch`/`dinner` titles fall back to
 * the note, so a sensor shows "Eating out" rather than nothing.
 */
export type ApiDayNotes = Record<MealType, string | null>;

export function dayNotes(day: PlanDay): ApiDayNotes {
  const notes = {} as ApiDayNotes;
  for (const mealType of MEAL_TYPE_LIST) notes[mealType] = day.meals[mealType].note?.text ?? null;
  return notes;
}
