import type { MealType } from "@/db/schema";

/**
 * The pure half of plan notes, copy-week and saved weeks: no database, no
 * server-only imports, so the browser can share the note rules and the fill
 * logic can be tested on its own. The half that reads and writes the plan is
 * src/lib/planWeek.ts.
 */

/**
 * The plan's three slots, in day order. Spelled out rather than imported from
 * the schema so the browser bundle that shares these helpers does not pull in
 * the ORM's table definitions.
 */
const SLOTS: readonly MealType[] = ["breakfast", "lunch", "dinner"];

/** Long enough for "At Grandma's for her birthday", short enough for a grid cell. */
export const MAX_PLAN_NOTE_LENGTH = 80;

/** The quick choices the slot picker offers; anything else is typed. */
export const NOTE_PRESETS = ["Eating out", "Leftovers", "Takeaway", "Skip"] as const;

/**
 * A note as it will be stored: inner runs of whitespace collapsed, trimmed,
 * cut to the maximum. Null when nothing is left — an all-spaces note is no
 * note, and the slot falls back to the recipe path.
 */
export function normalizePlanNote(text: string | null | undefined): string | null {
  if (typeof text !== "string") return null;
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_PLAN_NOTE_LENGTH).trim();
  return clean.length > 0 ? clean : null;
}

/** 0 = Sunday, for a YYYY-MM-DD string, read as a calendar date (no time zone). */
export function weekdayOfDate(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/** YYYY-MM-DD plus whole days, in calendar terms (no daylight-saving drift). */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * One slot of a saved week: `[{ weekday, mealType, recipeIds, note }]` is
 * what plan_templates.items holds. Keyed by weekday rather than date so it
 * can be laid onto any week.
 */
export interface TemplateItem {
  weekday: number;
  mealType: MealType;
  recipeIds: string[];
  note: string | null;
}

/** At most one per slot; a whole week is 21. */
export const MAX_TEMPLATE_ITEMS = 21;
export const MAX_TEMPLATE_NAME_LENGTH = 60;
/** Per calendar. Enough for a family's real patterns, not a dumping ground. */
export const MAX_TEMPLATES = 30;

/** The minimal shape of a plan week this needs — PlanDay satisfies it. */
export interface WeekLike {
  date: string;
  meals: Record<
    MealType,
    { recipes: { recipe: { id: string } }[]; note: { text: string } | null }
  >;
}

/**
 * A week's planned slots, as template items. Empty slots are left out, so an
 * item always means "put this here".
 *
 * Repeating meals are included like anything else: they are part of what the
 * week looked like. Applying never overwrites one, because rules are written
 * first and applying only fills empty slots.
 */
export function itemsFromWeek(days: WeekLike[]): TemplateItem[] {
  const items: TemplateItem[] = [];
  for (const day of days) {
    for (const mealType of SLOTS) {
      const slot = day.meals[mealType];
      if (!slot) continue;
      const recipeIds = slot.recipes.map((r) => r.recipe.id);
      const note = recipeIds.length > 0 ? null : normalizePlanNote(slot.note?.text);
      if (recipeIds.length === 0 && !note) continue;
      items.push({ weekday: weekdayOfDate(day.date), mealType, recipeIds, note });
    }
  }
  return items;
}

/**
 * Reads plan_templates.items back, dropping anything malformed rather than
 * failing the whole template: one bad slot should not cost a family their
 * saved Christmas week.
 */
export function parseTemplateItems(raw: string): TemplateItem[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const items: TemplateItem[] = [];
  for (const v of value) {
    if (!v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const weekday = o.weekday;
    const mealType = o.mealType;
    if (typeof weekday !== "number" || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
    if (typeof mealType !== "string" || !(SLOTS as readonly string[]).includes(mealType)) continue;
    const recipeIds = Array.isArray(o.recipeIds)
      ? [...new Set(o.recipeIds.filter((id): id is string => typeof id === "string" && id.length > 0))]
      : [];
    const note = recipeIds.length > 0 ? null : normalizePlanNote(typeof o.note === "string" ? o.note : null);
    if (recipeIds.length === 0 && !note) continue;
    items.push({ weekday, mealType: mealType as MealType, recipeIds, note });
  }
  return items.slice(0, MAX_TEMPLATE_ITEMS);
}

/** One slot to write: recipes, or (with no recipes) a note. */
export interface FillWrite {
  date: string;
  mealType: MealType;
  recipeIds: string[];
  note: string | null;
}

export interface FillPlan {
  writes: FillWrite[];
  /** Slots skipped because something was already planned there. */
  occupied: number;
  /** Slots skipped because their day in the target week has passed. */
  past: number;
  /** Slots skipped because none of their recipes can be used in this calendar any more. */
  unavailable: number;
}

/**
 * Lays template items onto a week, deciding what to write and why anything
 * was skipped. Writes nothing itself.
 *
 *  - `weekDays` is the target week's seven dates, Sunday first.
 *  - Days before `today` are history and never written.
 *  - `isOccupied` says whether a slot already holds anything (a recipe, a
 *    note, a repeating meal); only empty slots are filled.
 *  - `isUsable` says whether a recipe still exists and may be planned in this
 *    calendar. Unusable ids are dropped from a slot; a slot left with nothing
 *    is skipped rather than planted with an empty meal.
 */
export function planFill(
  items: TemplateItem[],
  weekDays: { date: string }[],
  today: string,
  isOccupied: (date: string, mealType: MealType) => boolean,
  isUsable: (recipeId: string) => boolean
): FillPlan {
  const byWeekday = new Map(weekDays.map((d) => [weekdayOfDate(d.date), d.date]));
  const plan: FillPlan = { writes: [], occupied: 0, past: 0, unavailable: 0 };
  const seen = new Set<string>();
  for (const item of items) {
    const date = byWeekday.get(item.weekday);
    if (!date) continue;
    // A hand-edited template could name one slot twice; the first wins.
    const key = `${date}|${item.mealType}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (date < today) {
      plan.past++;
      continue;
    }
    if (isOccupied(date, item.mealType)) {
      plan.occupied++;
      continue;
    }
    const recipeIds = item.recipeIds.filter(isUsable);
    if (recipeIds.length > 0) {
      plan.writes.push({ date, mealType: item.mealType, recipeIds, note: null });
    } else if (item.recipeIds.length === 0 && item.note) {
      plan.writes.push({ date, mealType: item.mealType, recipeIds: [], note: item.note });
    } else {
      plan.unavailable++;
    }
  }
  plan.writes.sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.mealType) - SLOTS.indexOf(b.mealType));
  return plan;
}

/**
 * "Placed 9 meals; 3 slots already had something." — what copy-week and
 * applying a template report back.
 */
export function describeFill(plan: Pick<FillPlan, "occupied" | "past" | "unavailable">, placed: number): string {
  // Nothing placed and nothing skipped: the week being copied was empty.
  if (placed === 0 && plan.occupied === 0 && plan.past === 0 && plan.unavailable === 0) {
    return "There was nothing to copy — that week has no meals planned.";
  }
  const parts = [
    placed === 0 ? "Nothing placed" : `Placed ${placed} meal${placed === 1 ? "" : "s"}`,
  ];
  if (plan.occupied > 0) {
    parts.push(`${plan.occupied} slot${plan.occupied === 1 ? " already had" : "s already had"} something`);
  }
  if (plan.past > 0) {
    parts.push(plan.past === 1 ? "1 was on a day that has passed" : `${plan.past} were on days that have passed`);
  }
  if (plan.unavailable > 0) {
    parts.push(
      `${plan.unavailable} had recipes that aren't in this plan's jar any more`
    );
  }
  return `${parts.join("; ")}.`;
}
