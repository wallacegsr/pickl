import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { it } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { recipes, users } from "@/db/schema";
import { addUp, nutritionFacts, nutritionOf, type Nutrition } from "@/lib/nutrition";
import { getWeekPlan, setPlanEntry } from "@/lib/plan";
import { planGrid } from "@/lib/planGrid";

const food = (calories: number | null, protein: number | null = null): Nutrition => ({ calories, protein, carbs: null, fat: null });

it("adds up a day, and says when a figure leaves something out", () => {
  const whole = addUp([food(500, 20), food(700, 30)])!;
  assert.deepEqual([whole.total.calories, whole.total.protein, whole.total.carbs], [1200, 50, null]);
  assert.equal(whole.atLeast.calories, false);

  // The second has calories but doesn't say how much protein.
  const some = addUp([food(500, 20), food(700)])!;
  assert.deepEqual([some.total.calories, some.atLeast.calories], [1200, false]);
  assert.deepEqual([some.total.protein, some.atLeast.protein], [20, true]);

  // Something eaten with no figures at all.
  assert.equal(addUp([food(500), null])!.atLeast.calories, true);
});

it("tells none from not known", () => {
  assert.equal(addUp([]), null);
  assert.equal(addUp([null, null]), null);
  assert.equal(addUp([food(0)])!.total.calories, 0);
  const says = (caloriesPerServing: number | null) =>
    nutritionOf({ caloriesPerServing, proteinGrams: null, carbsGrams: null, fatGrams: null });
  assert.equal(says(null), null);
  assert.equal(says(0)?.calories, 0);
});

it("writes figures the way the reader does", () => {
  const { total, atLeast } = addUp([food(1240, 52), food(100)])!;
  const written = (locale?: string) => nutritionFacts(total, { atLeast, locale }).map((f) => `${f.value} ${f.unit}`);
  assert.deepEqual(written("en-US"), ["1,340 kcal", "52+ g protein"]);
  assert.deepEqual(written("de-DE"), ["1.340 kcal", "52+ g protein"]);
  assert.deepEqual(written(), ["1340 kcal", "52+ g protein"]);
});

it("gives the grid a recipe's figures, unless they're someone's own or not wanted", async () => {
  const home = await makeHousehold();
  const { householdId, userId } = home;
  const date = "2030-06-05";
  const shared = { householdId, scope: "shared" as const, userId: "" };
  const mine = { householdId, scope: "private" as const, userId };

  const stew = await makeRecipe(home, "Stew");
  const plain = await makeRecipe(home, "Plain");
  const secret = await makeRecipe(home, "Secret");
  for (const id of [stew, secret]) db.update(recipes).set({ caloriesPerServing: 520 }).where(eq(recipes.id, id)).run();
  for (const { scope, userId: owner } of [shared, mine]) {
    setPlanEntry({
      householdId, scope, userId: owner, date, today: date, mealType: "dinner",
      recipeIds: [stew, plain, secret], actingUserId: userId, action: "manual_set",
    });
  }
  // Planned while it was everyone's, then moved into this person's stash.
  db.update(recipes).set({ visibility: "private", ownerUserId: userId }).where(eq(recipes.id, secret)).run();

  const calories = (context: typeof shared | typeof mine) => {
    const days = planGrid(getWeekPlan(householdId, date, context.scope, context.userId), context, userId, date);
    return days.find((d) => d.date === date)!.meals.dinner.recipes.map((r) => ("nutrition" in r ? (r.nutrition?.calories ?? null) : "absent"));
  };
  assert.deepEqual(calories(shared), [520, null, null]);
  assert.deepEqual(calories(mine), [520, null, 520]);

  db.update(users).set({ showPlanNutrition: false }).where(eq(users.id, userId)).run();
  assert.deepEqual(calories(shared), ["absent", "absent", "absent"]);
});
