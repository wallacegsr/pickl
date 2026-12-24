/**
 * What a recipe says about nutrition, and what a day of them adds up to.
 *
 * Free of React and the database, so the server and the browser can both use it.
 */

/** Per serving. Null is "the recipe doesn't say", which is not the same as none. */
export interface Nutrition {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

type Nutrient = keyof Nutrition;

const NUTRIENTS: { key: Nutrient; unit: string; grams: boolean }[] = [
  { key: "calories", unit: "kcal", grams: false },
  { key: "protein", unit: "protein", grams: true },
  { key: "carbs", unit: "carbs", grams: true },
  { key: "fat", unit: "fat", grams: true },
];

/** A recipe's figures, or null when it has none at all. */
export function nutritionOf(recipe: {
  caloriesPerServing: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
}): Nutrition | null {
  const nutrition = {
    calories: recipe.caloriesPerServing,
    protein: recipe.proteinGrams,
    carbs: recipe.carbsGrams,
    fat: recipe.fatGrams,
  };
  return NUTRIENTS.some(({ key }) => nutrition[key] != null) ? nutrition : null;
}

export interface NutritionTotal {
  total: Nutrition;
  /** The figures that leave something out, because not everything eaten has them. */
  atLeast: Record<Nutrient, boolean>;
}

/**
 * One serving of each, added up. Null for something with no figures: it still
 * counts as eaten, so the total becomes "at least". Null when nothing has any.
 */
export function addUp(eaten: (Nutrition | null)[]): NutritionTotal | null {
  if (!eaten.some(Boolean)) return null;
  const total: Nutrition = { calories: null, protein: null, carbs: null, fat: null };
  const atLeast = { calories: false, protein: false, carbs: false, fat: false };
  for (const { key } of NUTRIENTS) {
    const known = eaten.map((n) => n?.[key]).filter((n) => n != null);
    if (known.length > 0) total[key] = known.reduce((sum, n) => sum + n, 0);
    atLeast[key] = known.length < eaten.length;
  }
  return { total, atLeast };
}

export interface NutritionFact {
  key: Nutrient;
  /** "1,240", "18 g", or "1,240+" for a total that leaves something out. */
  value: string;
  unit: string;
}

/** The figures there are, in the order they are always given, ready to show. */
export function nutritionFacts(
  nutrition: Nutrition,
  { atLeast, locale }: { atLeast?: NutritionTotal["atLeast"]; locale?: string | null } = {}
): NutritionFact[] {
  return NUTRIENTS.flatMap(({ key, unit, grams }) => {
    const amount = nutrition[key];
    if (amount == null) return [];
    // Without a locale (the server doesn't know it) there is no separator to get wrong.
    const number = locale ? amount.toLocaleString(locale) : String(amount);
    return [{ key, unit, value: `${number}${atLeast?.[key] ? "+" : ""}${grams ? " g" : ""}` }];
  });
}
