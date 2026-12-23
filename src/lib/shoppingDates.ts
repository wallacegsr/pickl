import { isRealDate, weekStartOf } from "@/lib/dates";
import { weeksFromNow } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";

/**
 * Which days a shopping list is for. The plan goes by the week, Sunday to
 * Saturday; a shop doesn't, and one done on a Thursday is for the days up to
 * the next. Client-safe.
 */

/** Both ends included. */
export interface DateRange {
  from: string;
  to: string;
}

/** The quick choices on the list, offered in the week that has today in it. */
export const SHOPPING_DAYS = ["today", "next7", "week"] as const;
export type ShoppingDays = (typeof SHOPPING_DAYS)[number];

/** A month's shop. It also keeps a list, and one tick of it, a reasonable size. */
export const MAX_SHOPPING_DAYS = 31;

export function nextSevenDays(today: string): DateRange {
  return { from: today, to: shiftDate(today, 6) };
}

export function weekRange(week: string): DateRange {
  const from = weekStartOf(week);
  return { from, to: shiftDate(from, 6) };
}

/** How many days a range has, counting both ends. */
export function rangeLength({ from, to }: DateRange): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * The dates a `?from=&to=` asks for, or null when it doesn't name two real
 * ones. The wrong way round is taken as meant the other way, and too long a
 * range is cut to what a list can hold.
 */
export function requestedRange(from: unknown, to: unknown): DateRange | null {
  if (!isRealDate(from) || !isRealDate(to)) return null;
  const range = from <= to ? { from, to } : { from: to, to: from };
  return rangeLength(range) > MAX_SHOPPING_DAYS
    ? { from: range.from, to: shiftDate(range.from, MAX_SHOPPING_DAYS - 1) }
    : range;
}

/**
 * The days to load for a week's list. This week's reaches on to the end of
 * the next seven days, so all three quick choices are there to switch between
 * at once — in a shop, with one bar of signal.
 */
export function loadedRange(week: string, today: string): DateRange {
  const range = weekRange(week);
  if (weeksFromNow(week, today) !== 0) return range;
  const { to } = nextSevenDays(today);
  return to > range.to ? { from: range.from, to } : range;
}

/** The days one of the quick choices shows. */
export function shownRange(days: ShoppingDays, today: string): DateRange {
  if (days === "today") return { from: today, to: today };
  return days === "next7" ? nextSevenDays(today) : weekRange(today);
}

/**
 * Whether something added by hand belongs on a list for these dates. It is
 * kept with a week rather than a day, so it counts if any of its week does:
 * you went shopping today, and it was on the list.
 */
export function weekTouches(week: string, { from, to }: DateRange): boolean {
  return week >= weekStartOf(from) && week <= to;
}

/** The day something added to this list goes under: today if it is on it, else its first. */
export function dayToAddTo({ from, to }: DateRange, today: string): string {
  return today >= from && today <= to ? today : from;
}
