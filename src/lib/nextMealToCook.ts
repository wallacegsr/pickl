import { and, asc, eq, gte, isNotNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { planEntries, recipes, type MealType } from "@/db/schema";
import { ownerKey } from "@/lib/plan";
import type { PlanContext } from "@/lib/planContext";
import { MEAL_ORDER, addDays, isMealOver } from "@/lib/mealTimes";

/**
 * "What am I cooking next?" on the server, for the phone bar's Cook button.
 *
 * The same rule as the dashboard's Recipe quick look (nextPlannedMeal): the
 * first planned meal that isn't over yet — the rest of today, then the coming
 * days — skipping empty slots, and taking the first recipe in a slot (the
 * main, not the dessert beside it). Unlike the quick look it is not tied to
 * a week on screen, so it looks a week ahead from today.
 *
 * Callers pass calendars they have already authorised through
 * resolvePlanContext; this adds the recipe rule on top — only a recipe the
 * viewer can read (shared, or their own private one) is ever returned, so a
 * plan that names someone else's Secret Stash recipe is skipped rather than
 * opened into a 404.
 */

/** How far ahead to look. A week covers "nothing until Friday's pizza". */
const HORIZON_DAYS = 7;

export interface MealToCook {
  planEntryId: string;
  recipeId: string;
  recipeName: string;
  date: string;
  mealType: MealType;
}

export function nextMealToCook(opts: {
  viewerId: string;
  /** In priority order: on a tie (same day and meal), the earlier calendar wins. */
  calendars: PlanContext[];
  today: string;
  /** Minutes past midnight in the viewer's own time zone. */
  minutesNow: number;
}): MealToCook | null {
  const { viewerId, calendars, today, minutesNow } = opts;
  const until = addDays(today, HORIZON_DAYS - 1);
  let best: (MealToCook & { rank: number }) | null = null;

  for (const [priority, calendar] of calendars.entries()) {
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
      .where(
        and(
          eq(planEntries.householdId, calendar.householdId),
          eq(planEntries.scope, calendar.scope),
          eq(planEntries.userId, ownerKey(calendar.scope, calendar.userId)),
          gte(planEntries.date, today),
          lte(planEntries.date, until),
          isNotNull(planEntries.recipeId),
          // Readable by the viewer, the same rule as findReadableRecipe.
          eq(recipes.householdId, calendar.householdId),
          or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, viewerId))
        )
      )
      .orderBy(asc(planEntries.date), asc(planEntries.position))
      .all();

    for (const row of rows) {
      const meal = row.mealType as MealType;
      const mealIndex = MEAL_ORDER.indexOf(meal);
      if (mealIndex < 0 || isMealOver(row.date, meal, today, minutesNow)) continue;
      // Date, then meal, then which calendar: one comparable number. Position
      // within a slot is already handled by the ORDER BY plus the strict `<`
      // below, which keeps the first row seen for a slot.
      const rank = Number(row.date.replaceAll("-", "")) * 100 + mealIndex * 10 + priority;
      if (!best || rank < best.rank) {
        best = { ...row, mealType: meal, rank };
      }
    }
  }

  if (!best) return null;
  const { planEntryId, recipeId, recipeName, date, mealType } = best;
  return { planEntryId, recipeId, recipeName, date, mealType };
}

/** Minutes past midnight now, in `zone` — or the server's own clock with no zone. */
export function minutesInTimeZone(now: Date, zone: string | null): number {
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const hour = Number(parts.find((p) => p.type === "hour")?.value);
      const minute = Number(parts.find((p) => p.type === "minute")?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) return hour * 60 + minute;
    } catch {
      // An unrecognised zone: fall through to the server clock.
    }
  }
  return now.getHours() * 60 + now.getMinutes();
}
