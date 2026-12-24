import { makeHousehold } from "@/test/database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, recipeImages, recipes, users } from "@/db/schema";
import { recordImport } from "@/lib/importAudit";
import { importRecipes, type ImportOptions } from "@/lib/recipeImport";
import type { SessionUser } from "@/lib/permissions";

/** One pixel. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function jar() {
  const { householdId, userId } = await makeHousehold();
  const user = { id: userId, householdId, role: "admin" } as SessionUser;
  const add = (items: unknown[], options?: ImportOptions, as = user) => {
    const { rows, photos } = importRecipes(as, householdId, items, options);
    return { did: rows.map((r) => r.status).join(" "), rows, photos };
  };
  const names = () => db.select({ name: recipes.name }).from(recipes).where(eq(recipes.householdId, householdId)).all().map((r) => r.name).sort();
  return { householdId, user, add, names };
}

const PAGE = "https://cakes.example/lemon-cake";

it("running the same file again adds nothing", async () => {
  const { add, names } = await jar();
  const file = [
    { name: "Lemon cake", sourceUrl: PAGE, ingredients: "3 lemons" },
    { name: "Gran's soup", ingredients: "2 leeks\n1 potato", instructions: "Boil." },
    { name: "Leftovers" },
  ];
  assert.equal(add(file).did, "imported imported imported");
  const again = add(file);
  assert.equal(again.did, "skipped skipped skipped");
  assert.match(again.rows[0]!.reason!, /by source URL/);
  assert.match(again.rows[1]!.reason!, /same ingredients or method/);
  assert.equal(names().length, 3);
  assert.equal(add(file, { allowDuplicates: true }).did, "imported imported imported");
});

it("knows a recipe without an address after one half of it was corrected, but not by name alone", async () => {
  const { add } = await jar();
  add([{ name: "Soup", ingredients: "2 leeks", instructions: "Boil." }]);
  assert.equal(add([{ name: "Soup", ingredients: "3 leeks", instructions: "Boil." }]).did, "skipped");
  assert.equal(add([{ name: "Soup", ingredients: "1 squash", instructions: "Roast." }]).did, "imported");
  // Neither has a method, which isn't the same as having the same one.
  assert.equal(add([{ name: "Salad", ingredients: "1 lettuce" }, { name: "Salad", ingredients: "2 beets" }]).did, "imported imported");
});

it("doesn't take a site's front page for a recipe's address", async () => {
  const { add } = await jar();
  const from = (name: string) => ({ name, sourceUrl: "https://www.seriouseats.example/", ingredients: name });
  assert.equal(add([from("Pizza"), from("Ragu")]).did, "imported imported");
  assert.equal(add([from("Pizza"), from("Pho")]).did, "skipped imported");
});

it("keeps two recipes from one page, in the same part of a file or a later one", async () => {
  const { add, names } = await jar();
  const cake = { name: "Lemon cake", sourceUrl: PAGE };
  const icing = { name: "Lemon icing", sourceUrl: PAGE };
  const syrup = { name: "Lemon syrup", sourceUrl: PAGE };
  assert.equal(add([cake, icing, cake]).did, "imported imported skipped");
  assert.equal(add([syrup, icing], { addedUrls: [PAGE] }).did, "imported skipped");
  assert.equal(names().length, 3);
  // Another day, the page is enough.
  assert.equal(add([{ ...cake, name: "Lemon drizzle" }]).did, "skipped");
});

it("someone else's stash neither shows nor gets in the way", async () => {
  const { add, householdId } = await jar();
  const otherId = randomUUID();
  db.insert(users)
    .values({ id: otherId, householdId, name: "Other", email: `${otherId}@example.test`, passwordHash: "x", role: "member" })
    .run();
  const other = { id: otherId, householdId, role: "member" } as SessionUser;
  const both = [{ name: "Pie", ingredients: "1 apple" }, { name: "Cake", sourceUrl: PAGE }];
  assert.equal(add(both, { visibility: "private" }, other).did, "imported imported");
  assert.equal(add(both, { visibility: "shared" }).did, "imported imported");
  // Now that everyone has them, another copy isn't needed.
  assert.equal(add(both, { visibility: "private" }).did, "skipped skipped");
});

it("stores a photo with its small copy, and adds photos to a recipe that had none", async () => {
  const { add, householdId } = await jar();
  const soup = { name: "Soup", ingredients: "2 leeks" };
  add([soup]);
  const photos = [{ data: PNG, thumb: PNG }, { data: PNG, thumb: "bm90IGFuIGltYWdl" }];
  const again = add([{ ...soup, photos }]);
  assert.equal(again.did, "skipped");
  assert.equal(again.photos, 2);
  const stored = db
    .select({ thumb: recipeImages.thumb })
    .from(recipeImages)
    .innerJoin(recipes, eq(recipes.id, recipeImages.recipeId))
    .where(eq(recipes.householdId, householdId))
    .orderBy(recipeImages.position)
    .all();
  assert.deepEqual(stored.map((p) => Boolean(p.thumb)), [true, false]);
  assert.equal(add([{ ...soup, photos }]).photos, 0);
});

it("an import sent in parts is one line in the audit log", async () => {
  const { user, householdId } = await jar();
  const notes = () => db.select({ notes: auditLog.notes }).from(auditLog).where(eq(auditLog.householdId, householdId)).all().map((r) => r.notes);
  const run = randomUUID();
  recordImport(user.id, { imported: 50, skipped: 1, failed: 0, photos: 40 }, run);
  recordImport(user.id, { imported: 0, skipped: 50, failed: 0, photos: 0 }, run);
  recordImport(user.id, { imported: 9, skipped: 0, failed: 2, photos: 3 }, run);
  assert.deepEqual(notes(), ["Imported 59 recipe(s), skipped 51 already in the jar, stored 43 photo(s), 2 could not be read"]);
  recordImport(user.id, { imported: 1, skipped: 0, failed: 0, photos: 0 });
  assert.equal(notes().length, 2);
});
