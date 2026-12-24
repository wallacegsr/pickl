import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { getWeekDays } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { isIngredientHeading } from "@/lib/ingredients";
import { setPlanEntry } from "@/lib/plan";
import { shiftDate, weekdayOfDate } from "@/lib/planSlots";
import { createRule, HORIZON_DAYS } from "@/lib/recurring";
import { shownRange } from "@/lib/shoppingDates";
import { addExtra, listExtras, listExtrasBetween } from "@/lib/shoppingExtras";
import { applyShoppingChanges, buildShoppingList, buildShoppingListWeek, setOnHand } from "@/lib/shoppingList";

async function weekWithTwoRecipes() {
  const home = await makeHousehold();
  const curry = await makeRecipe(home, "Curry", { ingredients: "2 onions\n\nSauce:\n1 tin tomatoes\n\n" });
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

it("leaves out lines that only name a part of the recipe", () => {
  for (const heading of ["Sauce:", "For the dough:", "To serve (optional): "]) assert.ok(isIngredientHeading(heading), heading);
  for (const item of ["2 cups flour, divided:", "½ onion:", "salt", "Dressing: 2 tbsp oil"]) assert.ok(!isIngredientHeading(item), item);
});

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

const MINUTE = 60_000;

it("ticks a combined item's lines together, skipping an extra that is gone", async () => {
  const { home, curry, pie, date, context, ticked } = await weekWithTwoRecipes();
  const lines = [curry, pie].map((recipeId) => ({
    kind: "line" as const, date, mealType: "dinner" as const, recipeId, ingredientText: "2 onions", onHand: true, ageMs: 0,
  }));
  const gone = { kind: "extra" as const, id: randomUUID(), onHand: true, ageMs: 0 };
  assert.deepEqual(
    applyShoppingChanges(context, [...lines, gone], home.userId).map((r) => r.status),
    ["saved", "saved", "gone"]
  );
  assert.deepEqual(ticked(), ["Curry: 2 onions", "Onion pie: 2 onions"]);
});

it("lets the last change made win, not the last to arrive", async () => {
  const { home, curry, date, context, ticked } = await weekWithTwoRecipes();
  const now = new Date();
  const send = (onHand: boolean, minutesAgo: number) =>
    applyShoppingChanges(
      context,
      [{ kind: "line", date, mealType: "dinner", recipeId: curry, ingredientText: "2 onions", onHand, ageMs: minutesAgo * MINUTE }],
      home.userId,
      now
    )[0]!.status;
  assert.equal(send(false, 5), "saved");
  // Ticked in the shop before that, on a phone only now back in signal.
  assert.equal(send(true, 10), "later");
  assert.deepEqual(ticked(), []);
  assert.equal(send(true, 1), "saved");
  // The same one again, its first answer having been lost.
  assert.equal(send(true, 1), "saved");
  assert.deepEqual(ticked(), ["Curry: 2 onions"]);
  // Changed your mind a moment after ticking: both arrive together, late.
  assert.equal(send(false, 0.5), "saved");
  assert.deepEqual(ticked(), []);
});

it("adds something once however often it is sent, and only to its own list", async () => {
  const { home, today, context } = await weekWithTwoRecipes();
  const milk = { kind: "add" as const, id: randomUUID(), week: today, text: "milk", ageMs: 10 * MINUTE };
  const status = (...changes: Parameters<typeof applyShoppingChanges>[1]) =>
    applyShoppingChanges(context, changes, home.userId).map((r) => r.status);
  assert.deepEqual(status(milk, { kind: "extra", id: milk.id, onHand: true, ageMs: 5 * MINUTE }), ["saved", "saved"]);
  assert.deepEqual(status(milk), ["saved"]);
  assert.deepEqual(listExtras(context, today).map((x) => [x.id, x.text, x.onHand]), [[milk.id, "milk", true]]);

  const other = await makeHousehold();
  const theirs = { householdId: other.householdId, scope: "shared" as const, userId: other.userId };
  assert.deepEqual(applyShoppingChanges(theirs, [milk], other.userId), [{ status: "refused", error: "Could not add that." }]);
  assert.deepEqual(applyShoppingChanges(theirs, [{ kind: "remove", id: milk.id, ageMs: 0 }], other.userId), [{ status: "gone" }]);

  // Unticked since: still wanted, so an older removal doesn't take it away.
  assert.deepEqual(status({ kind: "extra", id: milk.id, onHand: false, ageMs: 0 }), ["saved"]);
  assert.deepEqual(status({ kind: "remove", id: milk.id, ageMs: 3 * MINUTE }), ["later"]);
  assert.deepEqual(status({ kind: "remove", id: milk.id, ageMs: 0 }), ["saved"]);
  assert.deepEqual(listExtras(context, today), []);
});

it("carries on past a change that can't be made", async () => {
  const { home, curry, today, date, context, ticked } = await weekWithTwoRecipes();
  const other = await makeHousehold();
  const notOurs = await makeRecipe(other, "Theirs", { ingredients: "1 lemon" });
  for (let i = 0; i < 200; i++) assert.ok(addExtra(context, today, `item ${i}`, home.userId).ok);
  const line = { kind: "line" as const, date, mealType: "dinner" as const, onHand: true, ageMs: 0 };
  assert.deepEqual(
    applyShoppingChanges(
      context,
      [
        { kind: "add", id: randomUUID(), week: today, text: "one too many", ageMs: 0 },
        { ...line, recipeId: notOurs, ingredientText: "1 lemon" },
        { ...line, recipeId: curry, ingredientText: "2 onions" },
      ],
      home.userId
    ),
    [{ status: "refused", error: "This week's list is full." }, { status: "gone" }, { status: "saved" }]
  );
  assert.deepEqual(ticked(), ["Curry: 2 onions"]);
});

it("keeps one household's list out of another's", async () => {
  const { today } = await weekWithTwoRecipes();
  const other = await makeHousehold();
  assert.deepEqual(buildShoppingListWeek(other.householdId, today, "shared", other.userId), []);
});

it("lists any run of days, over the end of a week and with both ends in it", async () => {
  const { home, pie, today, context } = await weekWithTwoRecipes();
  const plan = (date: string) =>
    setPlanEntry({
      ...context, today, date, mealType: "lunch", recipeIds: [pie], actingUserId: home.userId, action: "manual_set",
    });
  const { from, to } = shownRange("next7", today);
  for (const date of [from, to, shiftDate(to, 1)]) plan(date);
  const dates = buildShoppingList(home.householdId, { from, to }, "shared", home.userId).map((d) => d.date);
  assert.equal(dates[0], from);
  assert.equal(dates.at(-1), to);
});

it("has repeating meals in it for weeks nobody has opened yet", async () => {
  const { home, curry, today, context } = await weekWithTwoRecipes();
  const date = shiftDate(today, HORIZON_DAYS + 10);
  createRule({
    ...context,
    actingUserId: home.userId,
    input: {
      weekday: weekdayOfDate(date), mealType: "dinner", recipeId: curry, tag: null,
      everyWeeks: 1, startDate: date, endDate: null, enabled: true,
    },
  });
  const days = buildShoppingList(home.householdId, { from: date, to: date }, "shared", home.userId);
  assert.deepEqual(days.flatMap((d) => d.meals.map((m) => m.recipeName)), ["Curry"]);
});

it("brings what was added by hand from every week the dates touch", async () => {
  const { home, today, context } = await weekWithTwoRecipes();
  const nextWeek = shiftDate(today, 7);
  for (const [date, text] of [[today, "milk"], [nextWeek, "candles"], [shiftDate(today, 14), "ice"]]) {
    assert.ok(addExtra(context, date!, text!, home.userId).ok);
  }
  // Sorted: times are kept to the second, so these three were all added at once.
  const texts = (items: { text: string }[]) => items.map((x) => x.text).sort();
  assert.deepEqual(texts(listExtras(context, today)), ["milk"]);
  assert.deepEqual(texts(listExtrasBetween(context, { from: today, to: nextWeek })), ["candles", "milk"]);
});
