import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { it } from "node:test";
import { getWeekDays } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { setPlanEntry } from "@/lib/plan";
import { buildShoppingListWeek, setOnHand, setOnHandMany } from "@/lib/shoppingList";

async function weekWithTwoRecipes() {
  const home = await makeHousehold();
  const curry = await makeRecipe(home, "Curry", { ingredients: "2 onions\n1 tin tomatoes\n\n" });
  const pie = await makeRecipe(home, "Onion pie", { ingredients: "2 onions\n200g flour" });
  const today = householdToday(home.householdId);
  const date = getWeekDays(today).at(-1)!.date; // Saturday: never in the past
  setPlanEntry({
    householdId: home.householdId,
    today,
    date,
    scope: "shared",
    userId: home.userId,
    mealType: "dinner",
    recipeIds: [curry, pie],
    actingUserId: home.userId,
    action: "manual_set",
  });
  const context = { householdId: home.householdId, scope: "shared" as const, userId: home.userId };
  const ticked = () =>
    buildShoppingListWeek(home.householdId, today, "shared", home.userId)
      .flatMap((day) => day.meals)
      .flatMap((meal) => meal.ingredients.filter((i) => i.onHand).map((i) => `${meal.recipeName}: ${i.ingredientText}`));
  return { home, curry, pie, today, date, context, ticked };
}

it("lists each planned recipe's ingredients under its own name", async () => {
  const { home, today, date } = await weekWithTwoRecipes();
  const days = buildShoppingListWeek(home.householdId, today, "shared", home.userId);
  assert.deepEqual(days.map((d) => d.date), [date]);
  assert.deepEqual(
    days[0]!.meals.map((m) => [m.recipeName, m.ingredients.map((i) => i.ingredientText)]),
    [
      ["Curry", ["2 onions", "1 tin tomatoes"]],
      ["Onion pie", ["2 onions", "200g flour"]],
    ]
  );
});

it("ticks one recipe's line without ticking the same words in another", async () => {
  const { home, curry, date, context, ticked } = await weekWithTwoRecipes();
  const line = { date, mealType: "dinner" as const, recipeId: curry, ingredientText: "2 onions" };
  setOnHand({ ...context, ...line, onHand: true, actingUserId: home.userId });
  assert.deepEqual(ticked(), ["Curry: 2 onions"]);
  setOnHand({ ...context, ...line, onHand: false, actingUserId: home.userId });
  assert.deepEqual(ticked(), []);
});

it("ticks a combined item's lines together, skipping an extra that is gone", async () => {
  const { home, curry, pie, date, context, ticked } = await weekWithTwoRecipes();
  const lines = [curry, pie].map((recipeId) => ({
    date,
    mealType: "dinner" as const,
    recipeId,
    ingredientText: "2 onions",
  }));
  assert.deepEqual(setOnHandMany(context, lines, ["no-such-extra"], true, home.userId), { lines: 2, extras: 0 });
  assert.deepEqual(ticked(), ["Curry: 2 onions", "Onion pie: 2 onions"]);
});

it("keeps one household's list out of another's", async () => {
  const { today } = await weekWithTwoRecipes();
  const other = await makeHousehold();
  assert.deepEqual(buildShoppingListWeek(other.householdId, today, "shared", other.userId), []);
});
