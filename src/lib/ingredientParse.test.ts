import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  combineIngredients,
  foodKey,
  formatQuantity,
  parseIngredient,
  parseNumber,
  scaleIngredientLine,
  singularize,
} from "@/lib/ingredientParse";

/** What a line reads as, without the bookkeeping fields. */
function read(line: string) {
  const { quantity, quantityMax, unit, food, foodKey: key } = parseIngredient(line);
  return { quantity, quantityMax, unit, food, key };
}

const labels = (...lines: string[]) =>
  combineIngredients(lines.map((text) => ({ text, ref: null }))).map((item) => item.label);

describe("parseNumber", () => {
  const cases: [string, number | null][] = [
    ["2", 2],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["3/4", 0.75],
    ["1 1/2", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["1 ½", 1.5],
    ["1/0", null],
    ["", null],
    ["some", null],
  ];
  for (const [text, expected] of cases) {
    it(`reads ${JSON.stringify(text)} as ${expected}`, () => assert.equal(parseNumber(text), expected));
  }
});

describe("parseIngredient", () => {
  it("splits amount, unit, food and preparation", () => {
    const parsed = parseIngredient("1 1/2 cups plain flour, sifted");
    assert.equal(parsed.quantity, 1.5);
    assert.equal(parsed.unit, "cup");
    assert.equal(parsed.food, "plain flour");
    assert.equal(parsed.preparation, "sifted");
  });

  it("reads a unit glued to its number", () => {
    assert.deepEqual(read("250g butter"), {
      quantity: 250,
      quantityMax: null,
      unit: "g",
      food: "butter",
      key: "butter",
    });
  });

  it("reads a range", () => {
    const { quantity, quantityMax } = read("2-3 carrots");
    assert.deepEqual([quantity, quantityMax], [2, 3]);
  });

  it("tells T from t", () => {
    assert.equal(read("1 T sugar").unit, "tbsp");
    assert.equal(read("1 t sugar").unit, "tsp");
  });

  it("multiplies out packs, and drops the container from the food", () => {
    assert.deepEqual(read("2 x 400g tins chopped tomatoes"), {
      quantity: 800,
      quantityMax: null,
      unit: "g",
      food: "chopped tomatoes",
      key: "tomato",
    });
  });

  it("takes a pack size in brackets as a note, not the amount", () => {
    const { quantity, unit, food } = read("1 (14 oz) can coconut milk");
    assert.deepEqual([quantity, unit, food], [1, "can", "coconut milk"]);
  });

  it("does not take a word that starts like a unit for one", () => {
    const { quantity, unit, food } = read("2 large eggs");
    assert.deepEqual([quantity, unit, food], [2, null, "large eggs"]);
  });

  it("leaves a line with no amount alone", () => {
    const { quantity, unit, key } = read("Salt, to taste");
    assert.deepEqual([quantity, unit, key], [null, null, "salt"]);
  });
});

describe("foodKey", () => {
  it("ignores case, size, preparation and plurals", () => {
    assert.equal(foodKey("Large Red Onions"), foodKey("red onion"));
    assert.equal(foodKey("Jalapeños"), foodKey("jalapeno"));
  });

  it("keeps words that only look plural", () => {
    for (const word of ["hummus", "couscous", "asparagus", "swiss"]) assert.equal(singularize(word), word);
  });
});

describe("scaleIngredientLine", () => {
  const cases: [string, number, string][] = [
    ["1 1/2 cups flour, sifted", 2, "3 cups flour, sifted"],
    ["250g butter", 2, "500g butter"],
    ["2 tablespoons oil", 0.5, "1 tablespoon oil"],
    ["2 x 400g tins tomatoes", 1.5, "3 x 400g tins tomatoes"],
    ["1 large onion, chopped", 2, "2 large onions, chopped"],
    ["2 eggs", 0.5, "1 egg"],
    ["1 tomato", 3, "3 tomatoes"],
    ["Salt, to taste", 4, "Salt, to taste"],
    ["Pinch of saffron", 4, "Pinch of saffron"],
    ["2 eggs", 0, "2 eggs"],
  ];
  for (const [line, factor, expected] of cases) {
    it(`${line} × ${factor}`, () => assert.equal(scaleIngredientLine(line, factor), expected));
  }

  it("leaves numbers later in the line as they are", () => {
    assert.equal(scaleIngredientLine("2 chicken breasts (about 150g each)", 2), "4 chicken breasts (about 150g each)");
  });
});

describe("combineIngredients", () => {
  it("adds up the same food", () => {
    assert.deepEqual(labels("2 onions", "1 onion"), ["3 onions"]);
  });

  it("converts between units that measure the same thing", () => {
    assert.deepEqual(labels("500g flour", "1 kg flour"), ["1.5 kg flour"]);
  });

  it("keeps amounts it can't convert apart instead of guessing", () => {
    assert.deepEqual(labels("500g flour", "1 cup flour"), ["500 g + 1 cup flour"]);
  });

  it("never turns pints into millilitres", () => {
    assert.deepEqual(labels("1 pint milk", "500ml milk"), ["1 pint + 500 ml milk"]);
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

describe("formatQuantity", () => {
  it("writes fractions for cooking amounts and decimals for metric ones", () => {
    assert.equal(formatQuantity(1.5, "cup"), "1½");
    assert.equal(formatQuantity(1.5, "kg"), "1.5");
    assert.equal(formatQuantity(1 / 3, "tsp"), "⅓");
    assert.equal(formatQuantity(237.4, "g"), "235");
    assert.equal(formatQuantity(12.4), "12");
  });
});
