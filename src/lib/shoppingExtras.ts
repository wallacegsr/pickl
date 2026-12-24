import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { shoppingListItems } from "@/db/schema";
import { weekStartOf } from "@/lib/dates";
import { ownerKey } from "@/lib/plan";
import type { PlanContext } from "@/lib/planContext";
import { MAX_EXTRA_LENGTH } from "@/lib/shoppingChanges";
import type { DateRange } from "@/lib/shoppingDates";

/**
 * Shopping-list extras: things to buy that no planned recipe asked for.
 *
 * Every function takes the calendar (a resolved PlanContext) as well as any
 * item id, and matches on both. An id alone is never enough to reach an item,
 * so knowing one from another household's list — or someone's private list —
 * gets nowhere.
 */

export { MAX_EXTRA_LENGTH };
/** A week's list is a list, not a database; this stops a runaway script, not a family. */
export const MAX_EXTRAS_PER_WEEK = 200;

export interface ShoppingExtra {
  id: string;
  text: string;
  onHand: boolean;
  /** The Sunday of the week it was added to. */
  week: string;
}

/** The Sunday that starts the week containing `date`: the key extras are stored under. */
export function weekKey(date: string): string {
  return weekStartOf(date);
}

function calendarMatch(context: PlanContext) {
  return and(
    eq(shoppingListItems.householdId, context.householdId),
    eq(shoppingListItems.scope, context.scope),
    eq(shoppingListItems.userId, ownerKey(context.scope, context.userId))
  );
}

/** The week's extras for one calendar. */
export function listExtras(context: PlanContext, date: string): ShoppingExtra[] {
  return listExtrasBetween(context, { from: date, to: date });
}

/**
 * The extras of every week these dates touch, oldest first, so the list keeps
 * the order things were added in.
 */
export function listExtrasBetween(context: PlanContext, { from, to }: DateRange): ShoppingExtra[] {
  return db
    .select({
      id: shoppingListItems.id,
      text: shoppingListItems.text,
      onHand: shoppingListItems.onHand,
      week: shoppingListItems.week,
    })
    .from(shoppingListItems)
    .where(
      and(calendarMatch(context), gte(shoppingListItems.week, weekKey(from)), lte(shoppingListItems.week, weekKey(to)))
    )
    .orderBy(asc(shoppingListItems.createdAt), asc(shoppingListItems.id))
    .all();
}

export type ExtraResult =
  | { ok: true; item: ShoppingExtra }
  | { ok: false; status: number; error: string };

/**
 * `id` and `at` come from a browser that added it earlier and is only now able
 * to say so: the id it has been showing the item under, and when. An id this
 * calendar already has is the same item sent again, not a second one.
 */
export function addExtra(
  context: PlanContext,
  date: string,
  rawText: string,
  actingUserId: string,
  { id = randomUUID(), at = new Date() }: { id?: string; at?: Date } = {}
): ExtraResult {
  const text = rawText.replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, status: 400, error: "Enter something to add." };
  if (text.length > MAX_EXTRA_LENGTH) {
    return { ok: false, status: 400, error: `Keep it under ${MAX_EXTRA_LENGTH} characters.` };
  }
  const already = findExtra(context, id);
  if (already) {
    return { ok: true, item: { id, text: already.text, onHand: already.onHand, week: already.week } };
  }
  // Not on this calendar, but taken: say no more about it than that.
  if (db.select({ id: shoppingListItems.id }).from(shoppingListItems).where(eq(shoppingListItems.id, id)).get()) {
    return { ok: false, status: 409, error: "Could not add that." };
  }
  const week = weekKey(date);
  const existing = db
    .select({ n: count() })
    .from(shoppingListItems)
    .where(and(calendarMatch(context), eq(shoppingListItems.week, week)))
    .get();
  if ((existing?.n ?? 0) >= MAX_EXTRAS_PER_WEEK) {
    return { ok: false, status: 400, error: "This week's list is full." };
  }

  const item = { id, text, onHand: false, week };
  db.insert(shoppingListItems)
    .values({
      ...item,
      householdId: context.householdId,
      scope: context.scope,
      userId: ownerKey(context.scope, context.userId),
      createdByUserId: actingUserId,
      createdAt: at,
      updatedAt: at,
    })
    .run();
  return { ok: true, item };
}

/** The item, if it belongs to this calendar. Week is not part of the match: an id is unique. */
function findExtra(context: PlanContext, id: string) {
  return db
    .select()
    .from(shoppingListItems)
    .where(and(eq(shoppingListItems.id, id), calendarMatch(context)))
    .get();
}

/** Whether someone has changed an item since `at`, or removed it. */
export function extraSince(context: PlanContext, id: string, at: Date): "same" | "later" | "gone" {
  const row = findExtra(context, id);
  if (!row) return "gone";
  return row.updatedAt > at ? "later" : "same";
}

export function setExtraOnHand(
  context: PlanContext,
  id: string,
  onHand: boolean,
  at: Date = new Date()
): ShoppingExtra | null {
  const row = findExtra(context, id);
  if (!row) return null;
  db.update(shoppingListItems)
    .set({ onHand, updatedAt: at })
    .where(eq(shoppingListItems.id, row.id))
    .run();
  return { id: row.id, text: row.text, onHand, week: row.week };
}

export function deleteExtra(context: PlanContext, id: string): boolean {
  const row = findExtra(context, id);
  if (!row) return false;
  db.delete(shoppingListItems).where(eq(shoppingListItems.id, row.id)).run();
  return true;
}
