import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertText, ingredientLine } from "@/lib/recipeAmounts";

function each<T extends unknown[]>(cases: [string, ...T, string][], show: (line: string, ...rest: T) => string) {
  for (const [line, ...others] of cases) {
    const expected = others.pop() as string;
    const rest = others as unknown as T;
    it([line, ...rest].join(" × "), () => assert.equal(show(line, ...rest), expected));
  }
}

describe("ingredientLine, multiplied", () => {
  each<[number]>(
    [
      ["1 1/2 cups flour, sifted", 2, "3 cups flour, sifted"],
      ["250g butter", 2, "500g butter"],
      ["2 tablespoons oil", 0.5, "1 tablespoon oil"],
      ["2 to 3 cups stock", 0.5, "1–1½ cups stock"],
      ["2 x 400g tins tomatoes", 1.5, "3 x 400g tins tomatoes"],
      ["1 large onion, chopped", 2, "2 large onions, chopped"],
      ["2 eggs", 0.5, "1 egg"],
      ["1 tomato", 3, "3 tomatoes"],
      ["1 bay leaf", 2, "2 bay leaves"],
      ["1 garlic cloves, crushed", 2, "2 garlic cloves, crushed"],
      ["1 small head of fennel, sliced", 2, "2 small heads of fennel, sliced"],
      ["Salt, to taste", 4, "Salt, to taste"],
      ["Pinch of saffron", 4, "Pinch of saffron"],
      ["2 eggs", 0, "2 eggs"],
    ],
    (line, factor) => ingredientLine(line, { factor })
  );

  it("leaves numbers later in the line as they are", () => {
    assert.equal(ingredientLine("2 chicken breasts (about 150g each)", { factor: 2 }), "4 chicken breasts (about 150g each)");
  });

  describe("every part of the amount, however it is given", () => {
    each<[number]>(
      [
        ["1/2 cup (1 stick) butter, softened", 2, "1 cup (2 sticks) butter, softened"],
        ["200 g / 7 oz flour", 2, "400 g / 14 oz flour"],
        ["6 oz cheddar, grated (about 2 cups)", 0.5, "3 oz cheddar, grated (about 1 cup)"],
        ["2 lb 4 oz beef", 2, "4 lb 8 oz beef"],
        ["1 cup plus 2 tbsp sugar", 2, "2 cups plus 4 tbsp sugar"],
        ["1-1/2 cups sugar", 2, "3 cups sugar"],
        ["1 (14 oz) can coconut milk", 2, "2 (14 oz) cans coconut milk"],
        ["1 14-oz can coconut milk", 2, "2 14-oz cans coconut milk"],
        ["1 x 400g/14oz tin tomatoes", 2, "2 x 400g/14oz tin tomatoes"],
      ],
      (line, factor) => ingredientLine(line, { factor })
    );
  });
});

describe("ingredientLine, in metric", () => {
  const metric = (line: string) => ingredientLine(line, { units: "metric" });

  describe("weights, to what a scale would be read as", () => {
    each<[]>(
      [
        ["1 oz butter", "28 g butter"],
        ["8 oz mushrooms, sliced", "225 g mushrooms, sliced"],
        ["1 pound potatoes", "450 g potatoes"],
        ["2 lbs. chicken thighs", "900 g chicken thighs"],
        ["2 lb 4 oz stewing beef", "1 kg stewing beef"],
        ["1 to 2 pounds carrots", "450–900 g carrots"],
        ["2- to 3-pound chicken", "900 g–1.35 kg chicken"],
        ["500 g flour", "500 g flour"],
      ],
      metric
    );
  });

  describe("cups of what bakers weigh, in grams", () => {
    each<[]>(
      [
        ["1 1/2 cups all-purpose flour, sifted", "180 g all-purpose flour, sifted"],
        ["1 cup packed light brown sugar", "210 g packed light brown sugar"],
        ["1 cup plus 2 tablespoons sugar", "225 g sugar"],
        ["1/2 cup (1 stick) unsalted butter", "115 g unsalted butter"],
        ["1 cup butter at room temperature", "225 g butter at room temperature"],
        ["2 cups shredded mozzarella", "225 g shredded mozzarella"],
        ["1 cup rice, cooked as the packet says", "200 g rice, cooked as the packet says"],
      ],
      metric
    );
  });

  describe("and of anything poured, in millilitres", () => {
    each<[]>(
      [
        ["1 cup whole milk", "240 ml whole milk"],
        ["1/3 cup chicken or vegetable stock", "80 ml chicken or vegetable stock"],
        ["1 cup half-and-half", "240 ml half-and-half"],
        ["2 quarts water", "1.9 l water"],
        ["1 cup (8 oz) sour cream", "240 ml sour cream"],
      ],
      metric
    );
  });

  describe("the rest keep their cups, with the millilitres beside them", () => {
    each<[]>(
      [
        ["2 cups fresh spinach", "2 cups (480 ml) fresh spinach"],
        ["2 cups cooked rice", "2 cups (480 ml) cooked rice"],
        ["1 cup cheddar, cubed", "1 cup (240 ml) cheddar, cubed"],
        ["1 cup pecan halves", "1 cup (240 ml) pecan halves"],
        ["3 carrots, diced (about 1 cup)", "3 carrots, diced (about 1 cup / 240 ml)"],
      ],
      metric
    );
  });

  describe("the recipe's own figure, where it gives one", () => {
    each<[]>(
      [
        ["1 cup (125 g) flour", "125 g flour"],
        ["7 oz / 200 g flour", "200 g flour"],
        ["2 cups (8 ounces) grated cheddar", "225 g grated cheddar"],
        ["6 oz cheddar, grated (about 2 cups)", "170 g cheddar, grated"],
        ["10 oz peas (about 2 cups), thawed", "280 g peas, thawed"],
        ["1 pint/570ml milk", "570ml milk"],
        ["8 tbsp (4 oz) butter", "8 tbsp (115 g) butter"],
      ],
      metric
    );
  });

  describe("sizes, wherever they are in the line", () => {
    each<[]>(
      [
        ["2 (14.5 oz) cans tomatoes", "2 (410 g) cans tomatoes"],
        ["1 14-oz can coconut milk", "1 x 400 g can coconut milk"],
        ["8 (8-inch) flour tortillas", "8 (20 cm) flour tortillas"],
        ["1-inch piece of ginger, grated", "2.5 cm piece of ginger, grated"],
        ["3 lb pork, cut into 2-inch cubes", "1.35 kg pork, cut into 5 cm cubes"],
        ["1 cup warm water (110°F)", "240 ml warm water (43°C)"],
      ],
      metric
    );
  });

  describe("and nothing that has no answer", () => {
    each<[]>(
      [
        // British or American? A pint is one or the other.
        ["1 pint cherry tomatoes", "1 pint cherry tomatoes"],
        ["2 tbsp olive oil", "2 tbsp olive oil"],
        ["2 sticks celery", "2 sticks celery"],
        ["3 eggs", "3 eggs"],
        ["Salt, to taste", "Salt, to taste"],
        ["2 quart size jars", "2 quart size jars"],
      ],
      metric
    );
  });

  it("multiplies before it rounds", () => {
    assert.equal(ingredientLine("1/3 cup flour", { factor: 3, units: "metric" }), "120 g flour");
    assert.equal(ingredientLine("1-inch piece of ginger", { factor: 2, units: "metric" }), "5 cm piece of ginger");
    assert.equal(ingredientLine("2 x 14 oz tins tomatoes", { factor: 2, units: "metric" }), "4 x 400 g tins tomatoes");
  });
});

describe("ingredientLine, in imperial", () => {
  const imperial = (line: string) => ingredientLine(line, { units: "imperial" });

  describe("weights stay weights", () => {
    each<[]>(
      [
        ["100 g butter", "3½ oz butter"],
        ["250g plain flour", "9 oz plain flour"],
        ["500 g strong flour", "1 lb 2 oz strong flour"],
        ["1 kg potatoes", "2 lb 4 oz potatoes"],
        ["1–1.5 kg potatoes", "2 lb 4 oz–3 lb 4 oz potatoes"],
        ["7g sachet dried yeast", "¼ oz sachet dried yeast"],
        ["1 lb 2 oz flour", "1 lb 2 oz flour"],
        // Nobody's scales go down to an eighth and a bit.
        ["5 g salt", "5 g salt"],
      ],
      imperial
    );
  });

  describe("volumes, in the cups and spoons to hand", () => {
    each<[]>(
      [
        ["5 ml vanilla extract", "1 tsp vanilla extract"],
        ["30ml soy sauce", "2 tbsp soy sauce"],
        ["100ml milk", "3½ fl oz milk"],
        ["250 ml double cream", "1 cup double cream"],
        ["400 ml water", "1⅔ cups water"],
        ["1 litre stock", "4 cups stock"],
        ["2,5 dl milk", "1 cup milk"],
        ["1 x 400ml tin coconut milk", "1 x 13½ fl oz tin coconut milk"],
      ],
      imperial
    );
  });

  describe("the recipe's own figure, where it gives one", () => {
    each<[]>(
      [
        ["225g/8oz butter", "8oz butter"],
        ["125 g (½ cup) sugar", "½ cup sugar"],
        ["1 tbsp (15 ml) oil", "1 tbsp oil"],
        ["1 x 400g/14oz tin tomatoes", "1 x 14oz tin tomatoes"],
      ],
      imperial
    );
  });
});

describe("convertText, in metric", () => {
  const metric = (text: string) => convertText(text, "metric");

  describe("oven temperatures as an oven has them, and others exactly", () => {
    each<[]>(
      [
        ["Bake at 350°F.", "Bake at 180°C."],
        ["Heat the oven to 400 degrees F.", "Heat the oven to 200°C."],
        ["Heat the oven to 350 degrees.", "Heat the oven to 180°C."],
        ["In a 425-degree oven", "In a 220°C oven"],
        ["Fry at 350–375°F.", "Fry at 180–190°C."],
        ["until it reads 165°F", "until it reads 74°C"],
        ["Lower the oven by 25°F.", "Lower the oven by 15°C."],
        ["Freeze at 0°F.", "Freeze at -18°C."],
      ],
      metric
    );
  });

  describe("tins, slices and thicknesses", () => {
    each<[]>(
      [
        ["a 9x13 baking dish", "a 23 x 33 cm baking dish"],
        ["an 8-inch-round tin", "a 20 cm round tin"],
        ['a 9" x 13" pan', "a 23 x 33 cm pan"],
        ["¼- to ½-inch slices", "6–13 mm slices"],
        ["Roll out to 1/4 inch thick.", "Roll out to 6 mm thick."],
      ],
      metric
    );
  });

  describe("amounts, by what they are of", () => {
    each<[]>(
      [
        ["Whisk 1 cup flour into 1 cup of the milk.", "Whisk 120 g flour into 240 ml of the milk."],
        ["Add 1 cup of the flour mixture.", "Add 1 cup (240 ml) of the flour mixture."],
        ["Add it 1/2 cup at a time.", "Add it 1/2 cup (120 ml) at a time."],
        ["Cream 1/2 cup (1 stick) butter with the sugar.", "Cream 115 g butter with the sugar."],
        ["Add 2 lbs. of beef.", "Add 900 g of beef."],
        ["Fill six 6-ounce ramekins.", "Fill six 180 ml ramekins."],
      ],
      metric
    );
  });

  describe("and nothing that is already there, or isn't a measure", () => {
    for (const text of [
      "Bake at 350°F (180°C).",
      "Preheat to 200C (180C fan)/400F/Gas 6.",
      "Line a 23cm/9in springform tin.",
      "Grease a 20 x 30 cm tin.",
      "Fill a 12-cup muffin tin.",
      "Divide between 4 cups and chill.",
      "Turn it 180 degrees.",
      'Say "hello 9" and stir.',
      "Cook 2 in the pan. Then 3 in. Then rest.",
    ]) {
      it(text, () => assert.equal(metric(text), text));
    }
  });
});

describe("convertText, in imperial", () => {
  each<[]>(
    [
      ["Heat the oven to 180C/160C fan/gas 4.", "Heat the oven to 350°F/325°F fan/gas 4."],
      ["Freeze at -18°C.", "Freeze at 0°F."],
      ["a 20 cm tin", "an 8-inch tin"],
      ["Line 2 x 20cm round tins.", "Line 2 x 8-inch round tins."],
      ["Roll out to 5 mm thick, 30 cm across.", "Roll out to ¼ inch thick, 12 inches across."],
      ["Butter a 2-litre dish.", "Butter an 8-cup dish."],
      ["Add 250 ml water and 100 g butter.", "Add 1 cup water and 3½ oz butter."],
    ],
    (text) => convertText(text, "imperial")
  );

  it("leaves a recipe alone when asked for it as written", () => {
    const text = "Bake at 350°F in a 9-inch tin with 1 cup of milk.";
    assert.equal(convertText(text, "original"), text);
    assert.equal(ingredientLine("  1 cup  milk", { units: "original" }), "  1 cup  milk");
  });
});
