import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shoppingAisles } from "@/db/schema";
import type { AisleId } from "@/lib/aisles";

/**
 * The household's corrections to the built-in aisle guess (src/lib/aisles.ts):
 * "in our shop, tofu is with the veg". Only corrections are stored; a food
 * with no row uses the guess, so improving the dictionary later still reaches
 * every food nobody has moved.
 *
 * Household-wide, like the shop the household goes to.
 */

/** foodKey → aisle id, for the browser to combine with. */
export function aisleCorrections(householdId: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of db
    .select({ foodKey: shoppingAisles.foodKey, aisle: shoppingAisles.aisle })
    .from(shoppingAisles)
    .where(eq(shoppingAisles.householdId, householdId))
    .all()) {
    out[row.foodKey] = row.aisle;
  }
  return out;
}

/** Upserts the correction for one food. */
export function setAisleCorrection(householdId: string, key: string, aisle: AisleId) {
  const existing = db
    .select({ id: shoppingAisles.id })
    .from(shoppingAisles)
    .where(and(eq(shoppingAisles.householdId, householdId), eq(shoppingAisles.foodKey, key)))
    .get();
  if (existing) {
    db.update(shoppingAisles)
      .set({ aisle, updatedAt: new Date() })
      .where(eq(shoppingAisles.id, existing.id))
      .run();
  } else {
    db.insert(shoppingAisles)
      .values({ id: randomUUID(), householdId, foodKey: key, aisle, updatedAt: new Date() })
      .run();
  }
}

/** "Reset to default": forget the correction, so the guess applies again. */
export function clearAisleCorrection(householdId: string, key: string) {
  db.delete(shoppingAisles)
    .where(and(eq(shoppingAisles.householdId, householdId), eq(shoppingAisles.foodKey, key)))
    .run();
}
