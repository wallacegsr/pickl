import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { combineIngredients } from "@/lib/ingredientCombine";
import type { UnitSystem } from "@/lib/unitSystem";

const inUnits = (units: UnitSystem, ...lines: string[]) =>
  combineIngredients(lines.map((text) => ({ text, ref: null })), units).map((item) => item.label);
const labels = (...lines: string[]) => inUnits("original", ...lines);

describe("combineIngredients", () => {
  it("adds up the same food", () => {
    assert.deepEqual(labels("2 onions", "1 onion"), ["3 onions"]);
    assert.deepEqual(labels("1 bay leaf", "2 bay leaves"), ["3 bay leaves"]);
  });

  it("converts between units that measure the same thing", () => {
    assert.deepEqual(labels("500g flour", "1 kg flour"), ["1.5 kg flour"]);
  });

  it("counts every part of an amount", () => {
    assert.deepEqual(labels("1 cup plus 2 tbsp sugar", "2 tbsp sugar"), ["1¼ cups sugar"]);
    assert.deepEqual(labels("⅓ cup plus 2 tbsp oil", "1 tsp oil"), ["7⅔ tbsp oil"]);
  });

  it("uses cups for a total there is a cup measure for", () => {
    assert.deepEqual(labels("¼ cup oil", "4 tbsp oil"), ["½ cup oil"]);
    assert.deepEqual(labels("½ cup oil", "2 tbsp oil"), ["10 tbsp oil"]);
  });

  it("keeps amounts it can't convert apart instead of guessing", () => {
    assert.deepEqual(labels("500g flour", "1 cup flour"), ["500 g + 1 cup flour"]);
  });

  it("never turns pints into millilitres", () => {
    assert.deepEqual(labels("1 pint milk", "500ml milk"), ["1 pint + 500 ml milk"]);
    assert.deepEqual(inUnits("metric", "1 pint milk", "500ml milk"), ["1 pint + 500 ml milk"]);
  });

  it("buys the top of a range", () => {
    assert.deepEqual(labels("2-3 carrots"), ["3 carrots"]);
  });

  it("says when a line had no amount to add", () => {
    assert.deepEqual(labels("200g parmesan", "Parmesan, to serve"), ["200 g parmesan, and more"]);
  });

  it("keeps different foods apart, in the order they came", () => {
    assert.deepEqual(labels("1 red onion", "1 lemon", "2 red onions"), ["3 red onions", "1 lemon"]);
  });
});

describe("combineIngredients, in someone's units", () => {
  it("adds American and British recipes into one amount", () => {
    assert.deepEqual(inUnits("metric", "500g flour", "1 cup flour", "2 tbsp flour"), ["640 g flour"]);
    assert.deepEqual(inUnits("metric", "1 stick butter", "100 g butter"), ["215 g butter"]);
    assert.deepEqual(inUnits("imperial", "500 g mince", "1 lb mince"), ["2 lb 2 oz mince"]);
  });

  it("goes by the recipe's own figure in those units", () => {
    assert.deepEqual(inUnits("metric", "1 cup (125 g) flour", "200 g / 7 oz flour"), ["325 g flour"]);
    assert.deepEqual(inUnits("metric", "2 x 14 oz/400 g tins tomatoes"), ["800 g tomatoes"]);
  });

  it("keeps cups of what isn't poured or weighed", () => {
    assert.deepEqual(inUnits("metric", "1 cup spinach", "2 cups spinach"), ["3 cups (720 ml) spinach"]);
    assert.deepEqual(inUnits("metric", "1 cup milk", "2 cups milk"), ["720 ml milk"]);
  });

  it("leaves spoons, sticks and quarts to those who use them", () => {
    assert.deepEqual(inUnits("metric", "2 tbsp oil", "1 tbsp oil"), ["3 tbsp oil"]);
    assert.deepEqual(inUnits("imperial", "1 stick butter", "2 sticks butter"), ["3 sticks butter"]);
    assert.deepEqual(inUnits("imperial", "1 quart stock"), ["1 quart stock"]);
  });

  it("shows what someone typed the way they typed it, until it joins a recipe's", () => {
    const byHand = { text: "2 lb potatoes", ref: null, byHand: true };
    const recipe = { text: "1 lb potatoes", ref: null };
    const only = combineIngredients([byHand], "metric");
    assert.equal(only[0]!.label, "2 lb potatoes");
    const both = combineIngredients([recipe, byHand], "metric");
    assert.equal(both[0]!.label, "1.35 kg potatoes");
  });
});
