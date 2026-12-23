import type { Scope } from "@/db/schema";
import { weekStartOf } from "@/lib/dates";
import { weekdayOfDate } from "@/lib/planSlots";
import type { DateRange } from "@/lib/shoppingDates";

/**
 * Which week is on screen: what it is called, and how to link to one.
 * Client-safe.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / DAY_MS;
}

/** How many weeks `date`'s week is after this one; negative for a week that has passed. */
export function weeksFromNow(date: string, today: string): number {
  const sunday = (day: string) => dayNumber(day) - weekdayOfDate(day);
  return (sunday(date) - sunday(today)) / 7;
}

/** "This week", "Next week", "In 3 weeks", "2 weeks ago". */
export function weekName(date: string, today: string): string {
  const weeks = weeksFromNow(date, today);
  if (weeks === 0) return "This week";
  if (weeks === 1) return "Next week";
  if (weeks === -1) return "Last week";
  return weeks > 0 ? `In ${weeks} weeks` : `${-weeks} weeks ago`;
}

/**
 * A link to one plan in one week, on the page at `path`.
 *
 * This week is left out of the address rather than spelled out, so a page
 * bookmarked, installed or left open over the weekend shows the week it is
 * looked at in, not the one it was opened in. Dates picked for the shopping
 * list are always spelled out: they are those dates and no others.
 */
export function planHref(
  path: "/plan" | "/shopping",
  view: { today: string; scope: Scope; userId?: string } & ({ week: string } | { range: DateRange })
): string {
  const params = new URLSearchParams();
  if ("range" in view) {
    params.set("from", view.range.from);
    params.set("to", view.range.to);
  } else if (weeksFromNow(view.week, view.today) !== 0) {
    params.set("week", weekStartOf(view.week));
  }
  params.set("scope", view.scope);
  if (view.scope === "private" && view.userId) params.set("userId", view.userId);
  return `${path}?${params.toString()}`;
}
