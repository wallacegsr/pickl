"use client";

import { useSyncExternalStore } from "react";

/**
 * A plan date the way the person reading it writes dates: "13 Sep" in
 * London, "Sep 13" in New York — instead of the raw 2026-09-13.
 *
 * Two things this has to get right:
 *
 *  - No time-zone shifting. The date is a calendar date, not an instant, so
 *    it is built at midnight UTC and formatted in UTC. Formatting it in the
 *    browser's own zone would show the 12th for anyone west of Greenwich.
 *
 *  - No hydration mismatch. The server does not know the browser's locale
 *    (Accept-Language is a guess, and Intl's default can differ from it), so
 *    a locale-formatted server render would disagree with the browser's first
 *    render and React would throw the page's markup away. Instead the server
 *    and the hydrating render both draw the ISO date, and the locale form
 *    replaces it straight after: useSyncExternalStore with a server snapshot
 *    of null does exactly that, with no effect and no extra state.
 */

const noSubscribe = () => () => {};

/** The browser's locale after hydration; null on the server and while hydrating. */
export function useBrowserLocale(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => (typeof navigator !== "undefined" ? navigator.language || "en" : null),
    () => null
  );
}

/**
 * With the year, for reports and logs, which span more than one: "13 Sep
 * 2026" / "Sep 13, 2026".
 */
export const DATE_WITH_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

/** "13 Sep" / "Sep 13" for a YYYY-MM-DD string, in the given locale. */
export function formatPlanDate(
  date: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }
): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
      new Date(Date.UTC(y, m - 1, d))
    );
  } catch {
    // An unusable locale string falls back to the ISO date, never a crash.
    return date;
  }
}

/** "Dec 13 – 19" / "13–19 Dec" for two dates, as the locale joins them. */
export function formatPlanDateRange(from: string, to: string, locale: string): string {
  // Left to itself, a range over New Year spells out both years. In a week
  // that is two long numbers to say what nobody was wondering.
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${formatPlanDate(from, locale)} – ${formatPlanDate(to, locale)}`;
  const utc = (date: string) => new Date(`${date}T00:00:00Z`);
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).formatRange(
      utc(from),
      utc(to)
    );
  } catch {
    return `${from} – ${to}`;
  }
}

export default function PlanDate({
  date,
  className,
  options,
}: {
  date: string;
  className?: string;
  options?: Intl.DateTimeFormatOptions;
}) {
  const locale = useBrowserLocale();
  return (
    <time dateTime={date} className={className} title={date}>
      {locale ? formatPlanDate(date, locale, options) : date}
    </time>
  );
}
