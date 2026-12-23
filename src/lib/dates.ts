/**
 * Date helpers for a Sunday-start week (Sunday -> Saturday), working purely
 * with local-date strings (YYYY-MM-DD) so behavior is consistent regardless of
 * server timezone quirks.
 */

export function toDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseDateString(s: string): Date {
  const [year, month, day] = s.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

export function todayDateString(): string {
  return toDateString(new Date());
}

/** Returns the Sunday that starts the week containing the given date string. */
export function getSundayOfWeek(dateStr: string): Date {
  const d = parseDateString(dateStr);
  const dayOfWeek = d.getDay(); // 0 = Sunday, 1 = Monday, ... 6 = Saturday
  const sunday = new Date(d);
  // Sunday is day index 0, so the week start is simply that many days back.
  sunday.setDate(d.getDate() - dayOfWeek);
  return sunday;
}

/** The Sunday of the week holding `dateStr`, which is what names a week everywhere. */
export function weekStartOf(dateStr: string): string {
  return toDateString(getSundayOfWeek(dateStr));
}

/** Whether `value` is YYYY-MM-DD and a day that exists (not 30 February). */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * The week a `?week=` parameter asks for, as its Sunday. Any day of the week
 * will do; a missing one, or something that isn't a date, means this week.
 */
export function requestedWeek(param: unknown, today: string): string {
  return weekStartOf(isRealDate(param) ? param : today);
}

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export interface WeekDay {
  date: string;
  dayOfWeek: string;
}

function daysFrom(start: Date, count: number): WeekDay[] {
  const days: WeekDay[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push({ date: toDateString(d), dayOfWeek: DAY_NAMES[d.getDay()] });
  }
  return days;
}

/** Returns the 7 days (Sun-Sat) of the week containing dateStr. */
export function getWeekDays(dateStr: string): WeekDay[] {
  return daysFrom(getSundayOfWeek(dateStr), 7);
}

/** Every day from one date to another, both included; none if they are the wrong way round. */
export function getDaysBetween(from: string, to: string): WeekDay[] {
  const start = parseDateString(from);
  // Rounded, as a day the clocks change in is 23 or 25 hours long.
  const count = Math.round((parseDateString(to).getTime() - start.getTime()) / 86_400_000) + 1;
  return daysFrom(start, Math.max(0, count));
}

/**
 * The days of a week that can still be planned: from today through Saturday
 * for this week, all seven for a later one, none for one that has passed.
 */
export function getRemainingDaysInWeek(todayStr: string, weekOf: string = todayStr): WeekDay[] {
  return getWeekDays(weekOf).filter((d) => d.date >= todayStr);
}

/** Default local start hour used when exporting each meal type to iCal. */
export const MEAL_DEFAULT_HOUR: Record<string, number> = {
  breakfast: 8,
  lunch: 12,
  dinner: 18,
};

export const MEAL_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};
