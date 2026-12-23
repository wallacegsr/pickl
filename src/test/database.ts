import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

/**
 * A database of its own for a test file: a real SQLite file, brought up by
 * the real migrations, deleted when the file's tests are done.
 *
 * `@/db` reads DATABASE_PATH when it is first imported and import statements
 * run before anything else in a file, so a test imports this module first.
 * Node runs each test file in its own process, which is what keeps one file's
 * database out of another's.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pickl-test-"));
process.env.DATABASE_PATH = path.join(dir, "test.db");
process.env.NEXTAUTH_SECRET ??= "not-a-secret-only-used-by-the-tests";

after(async () => {
  const { db } = await import("@/db");
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A household with one admin. */
export async function makeHousehold(timeZone = "UTC") {
  const { db } = await import("@/db");
  const { households, users } = await import("@/db/schema");
  const householdId = randomUUID();
  const userId = randomUUID();
  db.insert(households).values({ id: householdId, name: "Test", timeZone }).run();
  db.insert(users)
    .values({
      id: userId,
      householdId,
      name: "Test",
      email: `${userId}@example.test`,
      passwordHash: "not-a-hash",
      role: "admin",
    })
    .run();
  return { householdId, userId };
}

export async function makeRecipe(
  home: { householdId: string; userId: string },
  name: string,
  more: { ingredients?: string; tag?: string; mealType?: string; privateTo?: string } = {}
): Promise<string> {
  const { db } = await import("@/db");
  const { recipes, recipeTags, tags } = await import("@/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const id = randomUUID();
  db.insert(recipes)
    .values({
      id,
      householdId: home.householdId,
      name,
      ingredients: more.ingredients ?? "",
      instructions: "",
      mealType: more.mealType ?? "any",
      visibility: more.privateTo ? "private" : "shared",
      ownerUserId: more.privateTo ?? null,
      createdByUserId: home.userId,
    })
    .run();
  if (more.tag) {
    const nameKey = more.tag.toLowerCase();
    const known = db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.householdId, home.householdId), eq(tags.nameKey, nameKey)))
      .get();
    const tagId = known?.id ?? randomUUID();
    if (!known) db.insert(tags).values({ id: tagId, householdId: home.householdId, name: more.tag, nameKey }).run();
    db.insert(recipeTags).values({ recipeId: id, tagId }).run();
  }
  return id;
}
