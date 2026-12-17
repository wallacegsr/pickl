import type { MealType } from "@/db/schema";
import { parseDateString, toDateString } from "@/lib/dates";

/**
 * When a planned meal counts as "over", shared by everything that asks
 * "what's next?" — the dashboard's Recipe quick look in the browser and the
 * phone bar's Cook button on the server — so the two can never disagree
 * about whether tonight's dinner is still ahead of you.
 *
 * Pure and client-safe: no database, no `next/*`. The caller supplies the
 * minutes past midnight in the VIEWER's time zone; neither side may use the
 * server clock for that (see src/lib/viewerToday.ts).
 */

export const MEAL_ORDER: MealType[] = ["breakfast", "lunch", "dinner"];

/**
 * When each meal counts as over, in minutes after midnight, local time. Pickl
 * has no meal times, so these are sensible defaults: breakfast is "next"
 * until mid-morning, lunch until mid-afternoon, dinner until late evening.
 */
export const MEAL_OVER_AT: Record<MealType, number> = {
  breakfast: 10 * 60 + 30,
  lunch: 15 * 60,
  dinner: 21 * 60,
};

/** Whether the meal on `date` is behind the viewer: an earlier day, or today and past its time. */
export function isMealOver(date: string, meal: MealType, today: string, minutesNow: number): boolean {
  if (date < today) return true;
  return date === today && minutesNow >= MEAL_OVER_AT[meal];
}

/** YYYY-MM-DD `days` after (or before, if negative) `date`. */
export function addDays(date: string, days: number): string {
  const d = parseDateString(date);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}
