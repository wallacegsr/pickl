import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { planEntries, recipeCooks, users, type RecipeCook } from "@/db/schema";
import { logAuditEntry } from "@/lib/audit";
import { canAccessPrivateCalendar, type SessionUser } from "@/lib/permissions";
import { findReadableRecipe } from "@/lib/recipes";

/**
 * "We made it": who cooked what, when, and how it went.
 *
 * A record is one person's. Anyone who can read the recipe can read its
 * records, including the notes — the recipe page says so beside the box — but
 * only the person who wrote one can change or delete it.
 *
 * Ratings feed the shake (ratingWeight below): a well-liked recipe comes up
 * more often and a disliked one rarely, but nothing is ever ruled out by a
 * rating alone. Ruling recipes out is what tags and deleting them are for.
 */

export const MIN_RATING = 1;
export const MAX_RATING = 5;

/** A cook record as the pages and the API see it. */
export interface CookRecord {
  id: string;
  recipeId: string;
  userId: string;
  userName: string;
  date: string;
  rating: number | null;
  note: string | null;
  planEntryId: string | null;
  /** True when the person asking wrote it, so the UI knows what it may offer to edit. */
  mine: boolean;
}

export type CookResult =
  | { ok: true; cook: CookRecord }
  | { ok: false; status: number; error: string };

function toRecord(row: RecipeCook, userName: string, viewerId: string): CookRecord {
  return {
    id: row.id,
    recipeId: row.recipeId,
    userId: row.userId,
    userName,
    date: row.date,
    rating: row.rating,
    note: row.note,
    planEntryId: row.planEntryId,
    mine: row.userId === viewerId,
  };
}

/** A recipe's cook records, newest first. The caller has already checked the recipe is readable. */
export function listCooksForRecipe(householdId: string, recipeId: string, viewerId: string): CookRecord[] {
  return db
    .select({ cook: recipeCooks, userName: users.name })
    .from(recipeCooks)
    .innerJoin(users, eq(users.id, recipeCooks.userId))
    .where(and(eq(recipeCooks.householdId, householdId), eq(recipeCooks.recipeId, recipeId)))
    .orderBy(desc(recipeCooks.date), desc(recipeCooks.createdAt))
    .limit(200)
    .all()
    .map((r) => toRecord(r.cook, r.userName, viewerId));
}

/**
 * The viewer's own records for these plan entries, keyed by entry id — what
 * the plan grid needs to show which past meals they have already rated.
 */
export function myCooksForEntries(userId: string, entryIds: string[]): Map<string, { id: string; rating: number | null }> {
  const map = new Map<string, { id: string; rating: number | null }>();
  if (entryIds.length === 0) return map;
  for (const row of db
    .select({ id: recipeCooks.id, entryId: recipeCooks.planEntryId, rating: recipeCooks.rating })
    .from(recipeCooks)
    .where(and(eq(recipeCooks.userId, userId), inArray(recipeCooks.planEntryId, entryIds)))
    .all()) {
    if (row.entryId) map.set(row.entryId, { id: row.id, rating: row.rating });
  }
  return map;
}

export interface RatingSummary {
  average: number;
  count: number;
  /** How many times it has been recorded as cooked, rated or not. */
  cooks: number;
}

/**
 * Average rating per recipe across the household. With `recipeIds`, only
 * those; without, every recipe that has a record.
 *
 * Household-wide rather than the asker's own ratings: a dinner is cooked for
 * everyone at the table, and the household's opinion is the useful one when
 * the shake chooses the next.
 */
export function ratingSummaries(householdId: string, recipeIds?: string[]): Map<string, RatingSummary> {
  const map = new Map<string, RatingSummary>();
  if (recipeIds && recipeIds.length === 0) return map;
  const where = recipeIds
    ? and(eq(recipeCooks.householdId, householdId), inArray(recipeCooks.recipeId, recipeIds))
    : eq(recipeCooks.householdId, householdId);
  for (const row of db
    .select({
      recipeId: recipeCooks.recipeId,
      average: sql<number | null>`avg(${recipeCooks.rating})`,
      count: sql<number>`count(${recipeCooks.rating})`,
      cooks: sql<number>`count(*)`,
    })
    .from(recipeCooks)
    .where(where)
    .groupBy(recipeCooks.recipeId)
    .all()) {
    map.set(row.recipeId, {
      average: row.average === null ? 0 : Number(row.average),
      count: Number(row.count),
      cooks: Number(row.cooks),
    });
  }
  return map;
}

/**
 * How much more (or less) likely the shake is to pick a recipe, from its
 * average rating. Unrated is 1, the same as a middling 3, so a recipe nobody
 * has rated yet is never at a disadvantage. A 5 is three times as likely as
 * that, a 1 a quarter as likely — rarely, never never.
 */
export function ratingWeight(summary: RatingSummary | undefined): number {
  if (!summary || summary.count === 0) return 1;
  const a = Math.min(MAX_RATING, Math.max(MIN_RATING, summary.average));
  // Piecewise-linear through 1 → 0.25, 3 → 1, 5 → 3.
  return a <= 3 ? 0.25 + ((a - 1) / 2) * 0.75 : 1 + ((a - 3) / 2) * 2;
}

/**
 * A shuffle that puts heavier items first more often (Efraimidis–Spirakis):
 * each item draws u^(1/w) and the list is sorted by that, descending. With
 * every weight 1 it is an ordinary uniform shuffle.
 */
export function weightedShuffle<T>(items: T[], weightOf: (item: T) => number): T[] {
  return items
    .map((item) => {
      const w = Math.max(weightOf(item), 1e-6);
      return { item, key: Math.pow(Math.random(), 1 / w) };
    })
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}

export interface RecordCookInput {
  user: SessionUser;
  householdId: string;
  recipeId: string;
  /** Today for the person, so a future day cannot be recorded as cooked. */
  today: string;
  /** The planned meal this is for, if any. Its date wins over `date`. */
  planEntryId?: string | null;
  date?: string | null;
  rating?: number | null;
  note?: string | null;
}

/**
 * Records a cook, or updates the one this person already has for that
 * planned meal — rating a dinner twice changes the rating rather than
 * counting it as cooked twice.
 */
export function recordCook(input: RecordCookInput): CookResult {
  const recipe = findReadableRecipe(input.householdId, input.user.id, input.recipeId);
  if (!recipe) return { ok: false, status: 404, error: "Recipe not found." };

  let date = input.date ?? input.today;
  let planEntryId: string | null = null;

  if (input.planEntryId) {
    const entry = db
      .select()
      .from(planEntries)
      .where(and(eq(planEntries.id, input.planEntryId), eq(planEntries.householdId, input.householdId)))
      .get();
    // A private entry is only rateable by someone who may see that calendar;
    // anything else is "not found", as an unreadable recipe is.
    const visible =
      entry &&
      (entry.scope === "shared" ||
        (entry.scope === "private" && canAccessPrivateCalendar(input.user, entry.userId)));
    if (!entry || !visible || entry.recipeId !== recipe.id) {
      return { ok: false, status: 404, error: "That meal is not on a plan you can see." };
    }
    planEntryId = entry.id;
    date = entry.date;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, status: 400, error: "Give the date as YYYY-MM-DD." };
  if (date > input.today) {
    return { ok: false, status: 400, error: "That day hasn't happened yet. Rate it once it's been cooked." };
  }
  const rating = input.rating ?? null;
  if (rating !== null && (!Number.isInteger(rating) || rating < MIN_RATING || rating > MAX_RATING)) {
    return { ok: false, status: 400, error: `A rating is a whole number from ${MIN_RATING} to ${MAX_RATING}.` };
  }
  const note = input.note?.trim() ? input.note.trim().slice(0, 2000) : null;

  const existing = planEntryId
    ? db
        .select()
        .from(recipeCooks)
        .where(and(eq(recipeCooks.userId, input.user.id), eq(recipeCooks.planEntryId, planEntryId)))
        .get()
    : undefined;

  let row: RecipeCook;
  if (existing) {
    db.update(recipeCooks)
      .set({ rating, note, updatedAt: new Date() })
      .where(eq(recipeCooks.id, existing.id))
      .run();
    row = { ...existing, rating, note };
  } else {
    row = {
      id: randomUUID(),
      householdId: input.householdId,
      recipeId: recipe.id,
      userId: input.user.id,
      planEntryId,
      date,
      rating,
      note,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    db.insert(recipeCooks).values(row).run();
  }

  logAuditEntry({
    userId: input.user.id,
    action: "recipe_cook",
    date,
    newRecipeId: recipe.id,
    notes: rating !== null ? `Rated ${rating}/${MAX_RATING}` : "Cooked",
  });

  return { ok: true, cook: toRecord(row, input.user.name ?? "", input.user.id) };
}

/** Changes the rating or note on one of your own records. */
export function updateCook(
  user: SessionUser,
  householdId: string,
  cookId: string,
  patch: { rating?: number | null; note?: string | null }
): CookResult {
  const row = db
    .select()
    .from(recipeCooks)
    .where(and(eq(recipeCooks.id, cookId), eq(recipeCooks.householdId, householdId)))
    .get();
  // Someone else's record is "not found" to you, the same as one that isn't there.
  if (!row || row.userId !== user.id) return { ok: false, status: 404, error: "Not found." };
  if (!findReadableRecipe(householdId, user.id, row.recipeId)) return { ok: false, status: 404, error: "Not found." };

  const rating = patch.rating === undefined ? row.rating : patch.rating;
  if (rating !== null && (!Number.isInteger(rating) || rating < MIN_RATING || rating > MAX_RATING)) {
    return { ok: false, status: 400, error: `A rating is a whole number from ${MIN_RATING} to ${MAX_RATING}.` };
  }
  const note =
    patch.note === undefined ? row.note : patch.note?.trim() ? patch.note.trim().slice(0, 2000) : null;

  db.update(recipeCooks).set({ rating, note, updatedAt: new Date() }).where(eq(recipeCooks.id, row.id)).run();
  logAuditEntry({
    userId: user.id,
    action: "recipe_cook",
    date: row.date,
    newRecipeId: row.recipeId,
    notes: rating !== null ? `Rated ${rating}/${MAX_RATING}` : "Rating removed",
  });
  return { ok: true, cook: toRecord({ ...row, rating, note }, user.name ?? "", user.id) };
}

/** Deletes one of your own records. */
export function deleteCook(user: SessionUser, householdId: string, cookId: string): { ok: true } | { ok: false; status: number; error: string } {
  const row = db
    .select()
    .from(recipeCooks)
    .where(and(eq(recipeCooks.id, cookId), eq(recipeCooks.householdId, householdId)))
    .get();
  if (!row || row.userId !== user.id) return { ok: false, status: 404, error: "Not found." };
  db.delete(recipeCooks).where(eq(recipeCooks.id, row.id)).run();
  logAuditEntry({
    userId: user.id,
    action: "recipe_cook_delete",
    date: row.date,
    oldRecipeId: row.recipeId,
  });
  return { ok: true };
}
