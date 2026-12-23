import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MealType } from "@/db/schema";
import { getRemainingDaysInWeek, getWeekDays } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import type { SessionUser } from "@/lib/permissions";
import { getSlotEntries, setPlanEntry } from "@/lib/plan";
import { shiftDate } from "@/lib/planSlots";
import { spinToday, spinWeek } from "@/lib/spin";

const DINNER: MealType = "dinner";

async function setUp(recipes: string[]) {
  const home = await makeHousehold();
  const ids: string[] = [];
  for (const name of recipes) ids.push(await makeRecipe(home, name));
  const today = householdToday(home.householdId);
  const input = {
    user: { id: home.userId, householdId: home.householdId, role: "admin" } as SessionUser,
    context: { householdId: home.householdId, scope: "shared" as const, userId: home.userId },
    today,
    mealTypes: [DINNER],
    includeDessert: false,
    filter: { tags: [], tagMatch: "any" as const, favoritesOnly: false },
  };
  const at = (date: string) =>
    getSlotEntries(home.householdId, date, "shared", home.userId, DINNER).map((e) => e.note ?? e.recipeId);
  const put = (date: string, what: { recipeIds?: string[]; note?: string }) =>
    setPlanEntry({
      ...input.context,
      today,
      date,
      mealType: DINNER,
      recipeIds: what.recipeIds ?? [],
      note: what.note,
      actingUserId: home.userId,
      action: "manual_set",
    });
  return { ids, today, input, at, put, days: getRemainingDaysInWeek(today).map((d) => d.date) };
}

describe("spinToday", () => {
  it("asks before replacing a meal or a note, and changes nothing meanwhile", async () => {
    const { ids, today, input, at, put } = await setUp(["Soup", "Pie"]);
    put(today, { recipeIds: [ids[0]!] });
    const meal = spinToday({ ...input, force: false });
    assert.equal(meal.kind === "conflict" && meal.conflicts[0]!.currentRecipes[0]!.name, "Soup");
    put(today, { note: "Eating out" });
    const note = spinToday({ ...input, force: false });
    assert.equal(note.kind === "conflict" && note.conflicts[0]!.note, "Eating out");
    assert.deepEqual(at(today), ["Eating out"]);
  });

  it("picks one of the recipes there are", async () => {
    const { ids, today, input, at } = await setUp(["Soup", "Pie"]);
    assert.equal(spinToday({ ...input, force: false }).kind, "done");
    assert.ok(ids.includes(at(today)[0]!));
  });

  it("says so when nothing fits, and leaves the slot empty", async () => {
    const { today, input, at } = await setUp([]);
    const result = spinToday({ ...input, force: false });
    assert.ok(result.kind === "done" && result.note);
    assert.deepEqual(at(today), []);
  });
});

describe("spinWeek", () => {
  it("fills every remaining day without repeating a recipe", async () => {
    const { input, days, at } = await setUp(["A", "B", "C", "D", "E", "F", "G"]);
    const result = spinWeek({ ...input, overwriteExisting: false });
    assert.equal(result.filledDates.length, days.length);
    const planned = days.map((d) => at(d)[0]);
    assert.equal(new Set(planned).size, days.length);
  });

  it("never replaces a note, even when told to overwrite", async () => {
    const { ids, input, days, at, put } = await setUp(["A", "B", "C", "D", "E", "F", "G"]);
    put(days.at(-1)!, { note: "At Grandma's" });
    spinWeek({ ...input, overwriteExisting: true });
    assert.deepEqual(at(days.at(-1)!), ["At Grandma's"]);
    for (const day of days.slice(0, -1)) assert.ok(ids.includes(at(day)[0]!));
  });

  it("leaves a meal chosen by hand unless told to overwrite", async () => {
    const { ids, input, days, at, put } = await setUp(["A", "B"]);
    put(days.at(-1)!, { recipeIds: [ids[0]!, ids[1]!] });
    spinWeek({ ...input, overwriteExisting: false });
    assert.deepEqual(at(days.at(-1)!), [ids[0], ids[1]]);
  });

  it("fills all seven days of a later week and leaves this one alone", async () => {
    const { input, today, days, at } = await setUp(["A", "B", "C", "D", "E", "F", "G"]);
    const next = getWeekDays(shiftDate(today, 7)).map((d) => d.date);
    const result = spinWeek({ ...input, weekOf: next[3], overwriteExisting: false });
    assert.deepEqual(result.filledDates.map((f) => f.date).sort(), next);
    for (const day of days) assert.deepEqual(at(day), []);
  });

  it("touches nothing in a week that has passed", async () => {
    const { input, today, at } = await setUp(["A", "B"]);
    const last = shiftDate(today, -7);
    const result = spinWeek({ ...input, weekOf: last, overwriteExisting: true });
    assert.deepEqual(result, { filledDates: [], unfilledCount: 0, note: null });
    for (const day of getWeekDays(last)) assert.deepEqual(at(day.date), []);
  });
});
