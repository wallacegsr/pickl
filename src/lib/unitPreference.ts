import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { isUnitSystem, type UnitSystem } from "@/lib/unitSystem";

/** The units someone reads amounts in: the viewer's own choice, whoever's plan or recipe it is. */
export function unitsFor(userId: string): UnitSystem {
  const units = db.select({ units: users.units }).from(users).where(eq(users.id, userId)).get()?.units;
  return isUnitSystem(units) ? units : "original";
}
