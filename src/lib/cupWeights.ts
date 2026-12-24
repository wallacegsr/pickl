import { singularize } from "@/lib/ingredientParse";

/**
 * What a US cup of a food weighs, so "2 cups flour" can be shown in grams.
 *
 * Only what people bake with and would rather weigh, and only where the name
 * says enough. A cup of "breadcrumbs" is 50 g or 110 g depending on which
 * kind, so that one stays a cup.
 *
 * Grams per cup, from King Arthur Baking's ingredient weight chart, December
 * 2026: https://www.kingarthurbaking.com/learn/ingredient-weight-chart
 */
const GRAMS_PER_CUP: [grams: number, foods: string[]][] = [
  [120, ["flour", "all-purpose flour", "plain flour", "bread flour", "strong flour", "strong bread flour"]],
  [120, ["cake flour", "buckwheat flour"]],
  [113, ["self-rising flour", "self-raising flour", "whole wheat flour", "wholewheat flour", "wholemeal flour"]],
  [106, ["rye flour"]],
  [99, ["spelt flour"]],
  [96, ["almond flour"]],
  [84, ["almond meal", "ground almonds"]],
  [128, ["coconut flour"]],
  [92, ["oat flour"]],
  [142, ["rice flour"]],
  [163, ["semolina", "semolina flour"]],
  [113, ["tapioca starch", "tapioca flour"]],
  // One word: British cornflour is starch, American corn flour is ground corn.
  [112, ["cornstarch", "corn starch", "cornflour"]],
  [198, ["sugar", "granulated sugar"]],
  [190, ["caster sugar", "castor sugar", "superfine sugar"]],
  [213, ["brown sugar"]],
  [113, ["powdered sugar", "icing sugar", "confectioners' sugar", "confectioners' powdered sugar"]],
  [220, ["demerara sugar"]],
  [180, ["turbinado sugar"]],
  [154, ["coconut sugar"]],
  [226, ["butter", "margarine", "butter or margarine"]],
  [184, ["shortening", "vegetable shortening"]],
  [84, ["cocoa", "cocoa powder"]],
  [170, ["chocolate chips", "semi-sweet chocolate chips"]],
  [89, ["oats", "rolled oats", "old-fashioned oats", "old-fashioned rolled oats", "porridge oats"]],
  [89, ["quick oats", "quick-cooking oats", "quick-cooking rolled oats"]],
  [140, ["steel-cut oats"]],
  [198, ["rice", "long-grain rice", "basmati rice", "jasmine rice", "long-grain basmati rice"]],
  [177, ["quinoa"]],
  [336, ["honey"]],
  [340, ["molasses"]],
  [312, ["corn syrup"]],
  [270, ["peanut butter"]],
  [272, ["almond butter"]],
  [50, ["panko", "panko breadcrumbs", "panko bread crumbs"]],
  [112, ["dried breadcrumbs", "dried bread crumbs", "dry breadcrumbs", "dry bread crumbs"]],
  [149, ["raisins"]],
  [113, ["walnuts", "walnut pieces"]],
  [114, ["pecans", "pecan pieces"]],
];

/** The same, for cheeses, which only fit in a cup once grated. */
const GRAMS_PER_CUP_GRATED: typeof GRAMS_PER_CUP = [
  [113, ["cheddar", "cheddar cheese", "mozzarella", "mozzarella cheese", "swiss cheese"]],
  [113, ["monterey jack", "monterey jack cheese", "jack cheese"]],
  [100, ["parmesan", "parmesan cheese", "parmigiano-reggiano", "parmigiano-reggiano cheese"]],
];

/** Words that say which kind, or what is done to it, without changing what a cup of it weighs. */
const NO_HEAVIER = new Set(
  (
    "unsalted salted cold cool chilled warm melted softened soft cubed diced chopped toasted " +
    "light dark golden white unbleached bleached organic packed firmly lightly loosely " +
    "unsweetened natural dutch process processed semisweet bittersweet milk mini miniature " +
    "creamy smooth crunchy chunky uncooked seedless " +
    "grated shredded finely coarsely freshly fresh sharp mild medium extra mature low moisture part skim fat reduced"
  ).split(" ")
);

function plainName(food: string): string {
  return food
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .split(/[^a-z]+/)
    .filter((word) => word && !NO_HEAVIER.has(word))
    .map(singularize)
    .join(" ")
    .replace(/^or | or$/g, "");
}

const byName = (table: typeof GRAMS_PER_CUP) =>
  new Map(table.flatMap(([grams, foods]) => foods.map((food) => [plainName(food), grams] as const)));
const WEIGHTS = byName(GRAMS_PER_CUP);
const GRATED_WEIGHTS = byName(GRAMS_PER_CUP_GRATED);

/**
 * Grams in a cup of `food`, or null when it isn't known, or the name doesn't
 * settle it ("cooked rice", "sifted flour"). `line` is where it was read, for
 * "1 cup cheddar, grated".
 */
export function gramsPerCup(food: string, line: string = food): number | null {
  const name = plainName(food);
  return WEIGHTS.get(name) ?? (/\b(?:grated|shredded)\b/i.test(line) ? GRATED_WEIGHTS.get(name) : null) ?? null;
}

/** Whether a stick of it is a quarter of a pound, as butter is sold in America. */
export function comesInSticks(food: string): boolean {
  return WEIGHTS.get(plainName(food)) === 226;
}

const LIQUIDS = new Set(
  (
    "water milk buttermilk cream yogurt yoghurt kefir fraiche crema broth stock bouillon dashi liquid " +
    "juice cider wine beer ale lager stout sherry port marsala vermouth brandy cognac rum whisky whiskey " +
    "bourbon vodka gin tequila liqueur champagne prosecco sake mirin oil vinegar sauce applesauce passata " +
    "puree syrup ketchup mayonnaise mayo salsa verde pesto tahini tamari aminos mustard guacamole hummus " +
    "coffee espresso tea soda cola soup gravy dressing marinade marinara brine"
  ).split(" ")
);

/** Whether `food` is poured or spooned, and so is as easily measured in millilitres as in cups. Its last word says. */
export function isLiquid(food: string): boolean {
  const words = food
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[a-z]+/g);
  if (!words) return false;
  return LIQUIDS.has(singularize(words[words.length - 1])) || words.slice(-3).join(" ") === "half and half";
}
