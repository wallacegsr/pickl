import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foodKey } from "@/lib/ingredientParse";
import { buildCombinedList, daysInUnits, type DayInput, type ExtraInput } from "@/lib/shoppingCombine";

type Line = string | [text: string, onHand: boolean];

function meal(date: string, recipe: string, lines: Line[]): DayInput {
  return {
    date,
    dayOfWeek: "Monday",
    meals: [
      {
        mealType: "dinner",
        recipeId: recipe,
        recipeName: recipe,
        ingredients: lines.map((line) => {
          const [ingredientText, onHand] = typeof line === "string" ? [line, false] : line;
          return { ingredientText, onHand };
        }),
      },
    ],
  };
}

const staple = (name: string) => ({ id: name, name, nameKey: foodKey(name) });
const extra = (text: string, onHand = false): ExtraInput => ({ id: text, text, onHand });

function toBuy(
  days: DayInput[],
  extras: ExtraInput[] = [],
  options: Parameters<typeof buildCombinedList>[2] = { staples: [] }
) {
  const list = buildCombinedList(days, extras, options);
  return {
    ...list,
    items: list.groups.flatMap((group) => group.items),
    aisleOf: (key: string) => list.groups.find((g) => g.items.some((i) => i.foodKey === key))?.aisle,
  };
}

describe("buildCombinedList", () => {
  it("adds up a week's recipes and what was added by hand", () => {
    const { items } = toBuy(
      [meal("2026-03-02", "Soup", ["2 onions"]), meal("2026-03-03", "Curry", ["1 onion, diced"])],
      [extra("1 onion")]
    );
    assert.deepEqual(items.map((i) => i.label), ["4 onions"]);
    assert.deepEqual(items[0]!.sources.map((s) => s.kind), ["line", "line", "extra"]);
  });

  it("ticks an item only once every line under it is ticked", () => {
    const half = toBuy([meal("2026-03-02", "Soup", [["2 onions", true]]), meal("2026-03-03", "Curry", ["1 onion"])]);
    assert.equal(half.items[0]!.onHand, false);
    const all = toBuy([
      meal("2026-03-02", "Soup", [["2 onions", true]]),
      meal("2026-03-03", "Curry", [["1 onion", true]]),
    ]);
    assert.equal(all.items[0]!.onHand, true);
  });

  it("sets staples aside, but still lists one added by hand", () => {
    const days = [meal("2026-03-02", "Soup", ["1 tsp sea salt", "2 onions"])];
    const options = { staples: [staple("Salt")] };
    const without = toBuy(days, [], options);
    assert.deepEqual(without.items.map((i) => i.foodKey), ["onion"]);
    assert.equal(without.cupboard.length, 1);

    const asked = toBuy(days, [extra("Salt")], options);
    assert.deepEqual(asked.items.map((i) => i.foodKey).sort(), ["onion", "salt"]);
    assert.equal(asked.cupboard.length, 1);
  });

  it("does not let a staple hide a different food with the same word in it", () => {
    const { items, cupboard } = toBuy([meal("2026-03-02", "Stew", ["1 red pepper", "2 tbsp peanut butter"])], [], {
      staples: [staple("Black pepper"), staple("Butter")],
    });
    assert.equal(items.length, 2);
    assert.equal(cupboard.length, 0);
  });

  it("puts tinned tomatoes with the tins, and follows the household's own aisles", () => {
    assert.equal(toBuy([meal("2026-03-02", "Ragu", ["1 tin chopped tomatoes"])]).aisleOf("tomato"), "tins-jars");
    assert.equal(toBuy([meal("2026-03-02", "Salad", ["3 tomatoes"])]).aisleOf("tomato"), "produce");
    const moved = toBuy([meal("2026-03-02", "Ragu", ["1 tin chopped tomatoes"])], [], {
      staples: [],
      aisleCorrections: { tomato: "produce" },
    });
    assert.equal(moved.aisleOf("tomato"), "produce");
  });

  it("has recipes' amounts in the reader's units, and a hand-added one as typed", () => {
    const week = [meal("2026-03-02", "Pie", ["1 lb potatoes", "2 cups flour"])];
    const { items } = toBuy(week, [extra("2 pounds plums")], { staples: [], units: "metric" });
    assert.deepEqual(items.map((i) => i.label).sort(), ["2 lb plums", "240 g flour", "450 g potatoes"]);
    // What is ticked is still the line as the recipe has it.
    assert.deepEqual(items.map((i) => i.sources[0]!.text).sort(), ["1 lb potatoes", "2 cups flour", "2 pounds plums"]);
  });

  it("is empty for a week with nothing planned", () => {
    assert.deepEqual(buildCombinedList([], [], { staples: [] }), { groups: [], cupboard: [] });
  });
});

describe("daysInUnits", () => {
  it("changes the words of each line and nothing else", () => {
    const [day] = daysInUnits([meal("2026-03-02", "Pie", [["1 lb potatoes", true], "2 eggs"])], "metric");
    assert.deepEqual(day!.meals[0]!.ingredients, [
      { ingredientText: "450 g potatoes", onHand: true },
      { ingredientText: "2 eggs", onHand: false },
    ]);
    assert.deepEqual([day!.date, day!.meals[0]!.recipeId], ["2026-03-02", "Pie"]);
  });
});
