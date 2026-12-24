import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foodKey, formatQuantity, parseIngredient, parseNumber, singularize, unitLabel } from "@/lib/ingredientParse";

/** What a line reads as, without the bookkeeping fields. */
function read(line: string) {
  const { quantity, quantityMax, unit, food, foodKey: key } = parseIngredient(line);
  return { quantity, quantityMax, unit, food, key };
}

describe("parseNumber", () => {
  const cases: [string, number | null][] = [
    ["2", 2],
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["3/4", 0.75],
    ["1 1/2", 1.5],
    ["1-1/2", 1.5],
    ["½", 0.5],
    ["1½", 1.5],
    ["1 ½", 1.5],
    [".25", 0.25],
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

  it("takes one without brackets the same way", () => {
    const { quantity, unit, food } = read("1 14-oz can coconut milk");
    assert.deepEqual([quantity, unit, food], [1, "can", "coconut milk"]);
  });

  it("adds up an amount given in two parts", () => {
    assert.deepEqual(read("2 lb 4 oz stewing beef"), {
      quantity: 2.25,
      quantityMax: null,
      unit: "lb",
      food: "stewing beef",
      key: "stewing beef",
    });
    const { quantity, unit, key } = read("1 cup plus 2 tablespoons flour");
    assert.deepEqual([quantity, unit, key], [1.125, "cup", "flour"]);
  });

  it("knows the same amount given twice", () => {
    for (const line of ["200 g / 7 oz plain flour", "200g (7oz) plain flour", "200 g plain flour (about 7 ounces)"]) {
      const { quantity, unit, key } = read(line);
      assert.deepEqual([quantity, unit, key], [200, "g", "plain flour"], line);
      assert.equal(parseIngredient(line).also.length, 1, line);
    }
  });

  it("does not take another amount for the same one", () => {
    // A different weight, the size of each, and what the brackets are really about.
    for (const line of [
      "1 lb beef (6 oz fat)",
      "2 chicken breasts (about 150g each)",
      "1 cup sugar, plus 1/4 cup (50 g) for the top",
    ]) {
      assert.deepEqual(parseIngredient(line).also, [], line);
    }
  });

  it("reads past the marks a web page leaves", () => {
    const { quantity, unit, key } = read("\u200b2 lbs. \u200b chicken thighs");
    assert.deepEqual([quantity, unit, key], [2, "lb", "chicken thigh"]);
  });

  it("does not take a jar's size for an amount", () => {
    const { quantity, unit } = read("2 quart size jars");
    assert.deepEqual([quantity, unit], [2, null]);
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

describe("formatQuantity", () => {
  it("writes fractions for cooking amounts and decimals for metric ones", () => {
    assert.equal(formatQuantity(1.5, "cup"), "1½");
    assert.equal(formatQuantity(1.5, "kg"), "1.5");
    assert.equal(formatQuantity(1 / 3, "tsp"), "⅓");
    assert.equal(formatQuantity(237.4, "g"), "235");
    assert.equal(formatQuantity(12.4), "12");
  });

  it("only says cups for more than one, once rounded", () => {
    assert.equal(unitLabel("cup", 1.03), "cup");
    assert.equal(unitLabel("cup", 1.25), "cups");
    assert.equal(unitLabel("g", 500), "g");
  });
});
