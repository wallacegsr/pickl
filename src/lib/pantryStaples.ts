import { randomUUID } from "node:crypto";
import { and, asc, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { pantryStaples } from "@/db/schema";
import { foodKey } from "@/lib/ingredientParse";
import type { StapleLike } from "@/lib/pantryStapleMatch";

/**
 * "Always in the cupboard": the household's pantry staples, stored.
 *
 * Household-wide — the household's list and every private one read the same
 * set, because the salt in the cupboard does not belong to one calendar.
 * Which lines a staple covers is decided in src/lib/pantryStapleMatch.ts
 * (pure, so the browser decides it the same way).
 *
 * Every function takes the household id and matches on it as well as on any
 * row id, so an id from another household reaches nothing.
 */

export const MAX_STAPLE_NAME_LENGTH = 80;
/** A cupboard, not a stock-take; this stops a runaway script, not a family. */
export const MAX_STAPLES = 200;

export type PantryStapleView = StapleLike;

export function listStaples(householdId: string): PantryStapleView[] {
  return db
    .select({ id: pantryStaples.id, name: pantryStaples.name, nameKey: pantryStaples.nameKey })
    .from(pantryStaples)
    .where(eq(pantryStaples.householdId, householdId))
    .orderBy(asc(pantryStaples.name), asc(pantryStaples.id))
    .all();
}

export type AddStapleResult =
  | { ok: true; staple: PantryStapleView; created: boolean }
  | { ok: false; status: number; error: string };

/**
 * Adds a staple, or answers with the one already there for the same food —
 * "Olive oil" and "extra virgin olive oil" are one staple, since they have
 * one key. Idempotent on purpose: "Always have this" tapped twice, or on two
 * phones, is not an error worth showing anyone.
 */
export function addStaple(householdId: string, rawName: string, actingUserId: string): AddStapleResult {
  const name = rawName.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, status: 400, error: "Enter something you always have." };
  if (name.length > MAX_STAPLE_NAME_LENGTH) {
    return { ok: false, status: 400, error: `Keep it under ${MAX_STAPLE_NAME_LENGTH} characters.` };
  }
  const nameKey = foodKey(name);
  if (!nameKey) {
    return { ok: false, status: 400, error: "That doesn't name a food — try \"salt\" or \"olive oil\"." };
  }

  const existing = db
    .select({ id: pantryStaples.id, name: pantryStaples.name, nameKey: pantryStaples.nameKey })
    .from(pantryStaples)
    .where(and(eq(pantryStaples.householdId, householdId), eq(pantryStaples.nameKey, nameKey)))
    .get();
  if (existing) return { ok: true, staple: existing, created: false };

  const total = db
    .select({ n: count() })
    .from(pantryStaples)
    .where(eq(pantryStaples.householdId, householdId))
    .get();
  if ((total?.n ?? 0) >= MAX_STAPLES) {
    return { ok: false, status: 400, error: "That's a full cupboard. Remove something first." };
  }

  const staple = { id: randomUUID(), name, nameKey };
  db.insert(pantryStaples)
    .values({ ...staple, householdId, createdByUserId: actingUserId, createdAt: new Date() })
    .run();
  return { ok: true, staple, created: true };
}

/** Removes a staple of this household. The removed row, or null when there was none. */
export function deleteStaple(householdId: string, id: string): PantryStapleView | null {
  const row = db
    .select({ id: pantryStaples.id, name: pantryStaples.name, nameKey: pantryStaples.nameKey })
    .from(pantryStaples)
    .where(and(eq(pantryStaples.id, id), eq(pantryStaples.householdId, householdId)))
    .get();
  if (!row) return null;
  db.delete(pantryStaples).where(eq(pantryStaples.id, row.id)).run();
  return row;
}
