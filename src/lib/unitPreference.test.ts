import { makeHousehold } from "@/test/database";
import assert from "node:assert/strict";
import { it } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { unitsFor } from "@/lib/unitPreference";

it("shows amounts as written until someone chooses, and never in units it doesn't know", async () => {
  const { userId } = await makeHousehold();
  const choose = (units: string) => db.update(users).set({ units }).where(eq(users.id, userId)).run();
  assert.equal(unitsFor(userId), "original");
  choose("metric");
  assert.equal(unitsFor(userId), "metric");
  choose("cubits");
  assert.equal(unitsFor(userId), "original");
  assert.equal(unitsFor("nobody"), "original");
});
