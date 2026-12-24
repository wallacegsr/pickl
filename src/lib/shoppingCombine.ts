import type { MealType } from "@/db/schema";
import { aisleFor, aisleLabel, aisleOrder, AISLES, isAisleId, type AisleId } from "@/lib/aisles";
import { combineIngredients, type MergeInput } from "@/lib/ingredientCombine";
import { parseIngredient } from "@/lib/ingredientParse";
import { stapleMatcher, type StapleLike } from "@/lib/pantryStapleMatch";
import { ingredientLine } from "@/lib/recipeAmounts";
import { rangeLength } from "@/lib/shoppingDates";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * The shopping list's "Combined" view: every line of the chosen days, plus the
 * week's extras, added up by food ("2 onions" + "1 onion" → "3 onions") and
 * grouped by aisle, with pantry staples set aside.
 *
 * Pure and client-safe. It runs in the browser for the panel, and on the
 * server for Download and /api/v1, from the same inputs — so what you see,
 * what you download and what Home Assistant counts cannot disagree. Only the
 * units can differ: /api/v1 has amounts as the recipes give them, and the
 * panel and Download have them the way the person reading likes.
 *
 * Nothing is stored about a combined item. Its tick is derived — ticked when
 * every line under it is — and ticking it writes each line's own row, so the
 * By meal view and its storage are exactly what they were.
 */

export interface DayInput {
  date: string;
  dayOfWeek: string;
  meals: {
    mealType: MealType;
    recipeId: string;
    recipeName: string;
    ingredients: { ingredientText: string; onHand: boolean }[];
  }[];
}

export interface ExtraInput {
  id: string;
  text: string;
  onHand: boolean;
}

/** One ingredient line of one planned recipe: what `shopping_list_status` keys on. */
export interface LineSource {
  kind: "line";
  date: string;
  /** "Mon", or "Mon 28" on a list with more than one Monday. */
  dayLabel: string;
  mealType: MealType;
  recipeId: string;
  recipeName: string;
  text: string;
  onHand: boolean;
}

export interface ExtraSource {
  kind: "extra";
  id: string;
  text: string;
  onHand: boolean;
}

export type ShoppingSource = LineSource | ExtraSource;

export interface CombinedShoppingItem {
  /** Unique within the list (a food can be both bought and in the cupboard — see below). */
  key: string;
  foodKey: string;
  /** "3 onions", "550 g + 2 tbsp butter", "Salt". */
  label: string;
  aisle: AisleId;
  /** True when the aisle is the household's correction rather than the guess. */
  aisleCorrected: boolean;
  /** Every line and extra under it is ticked. Always true in the cupboard. */
  onHand: boolean;
  /** The staple that covers it, for items in the cupboard group. */
  staple: StapleLike | null;
  sources: ShoppingSource[];
}

export interface AisleGroup {
  aisle: AisleId;
  label: string;
  items: CombinedShoppingItem[];
}

export interface CombinedShoppingList {
  /** Things to buy, by aisle in store-walk order. Empty aisles are left out. */
  groups: AisleGroup[];
  /** "Already in the cupboard": lines a staple covers. Not things to buy. */
  cupboard: CombinedShoppingItem[];
}

export interface CombineOptions {
  staples: readonly StapleLike[];
  /** foodKey → aisle id: the household's corrections. */
  aisleCorrections?: Record<string, string>;
  /** Whose units the amounts are in; as the recipes have them unless said. */
  units?: UnitSystem;
}

/** A line read as a food key, memoised: one week asks about "salt" many times. */
export function lineKeyReader(): (text: string) => string {
  const cache = new Map<string, string>();
  return (text) => {
    let key = cache.get(text);
    if (key === undefined) {
      key = parseIngredient(text).foodKey || text.toLowerCase().trim();
      cache.set(text, key);
    }
    return key;
  };
}

/** For a line's text, the staple covering it or null. Builds its caches once. */
export function stapleLineMatcher(staples: readonly StapleLike[]): (text: string) => StapleLike | null {
  const keyOf = lineKeyReader();
  const match = stapleMatcher(staples);
  return (text) => match(keyOf(text));
}

/**
 * "Tinned" said in the line rather than the food: "1 tin chopped tomatoes"
 * reads as the food "tomato", which the dictionary puts in Fruit & veg.
 */
const TIN_WORDS = /\b(tins?|cans?|tinned|canned)\b/i;

function capitalise(label: string): string {
  return label ? label[0].toUpperCase() + label.slice(1) : label;
}

/**
 * How a list names its days in passing: "Mon", which is enough until it runs
 * past a week and there are two. Then "Mon 28", which reads the same whichever
 * way round someone writes their dates.
 */
export function dayNamer(days: readonly { date: string }[]): (day: { date: string; dayOfWeek: string }) => string {
  const dates = days.map((d) => d.date).sort();
  const repeats = dates.length > 0 && rangeLength({ from: dates[0]!, to: dates.at(-1)! }) > 7;
  return (day) => day.dayOfWeek.slice(0, 3) + (repeats ? ` ${Number(day.date.slice(8))}` : "");
}

export function buildCombinedList(
  days: readonly DayInput[],
  extras: readonly ExtraInput[],
  options: CombineOptions
): CombinedShoppingList {
  const corrections = options.aisleCorrections ?? {};
  const stapleOf = stapleLineMatcher(options.staples);
  const nameDay = dayNamer(days);

  const toBuy: MergeInput<ShoppingSource>[] = [];
  const inCupboard: MergeInput<ShoppingSource>[] = [];
  for (const day of days) {
    for (const meal of day.meals) {
      for (const ing of meal.ingredients) {
        const ref: LineSource = {
          kind: "line",
          date: day.date,
          dayLabel: nameDay(day),
          mealType: meal.mealType,
          recipeId: meal.recipeId,
          recipeName: meal.recipeName,
          text: ing.ingredientText,
          onHand: ing.onHand,
        };
        (stapleOf(ing.ingredientText) ? inCupboard : toBuy).push({ text: ing.ingredientText, ref });
      }
    }
  }
  // Extras are never staples. Someone typed "salt" onto this week's list by
  // hand (or said "we're out of salt" to the assistant): that is the one time
  // the salt is not in the cupboard. It is combined apart from the recipes'
  // salt, which stays in the cupboard group, so both read truthfully.
  for (const extra of extras) {
    toBuy.push({
      text: extra.text,
      byHand: true,
      ref: { kind: "extra", id: extra.id, text: extra.text, onHand: extra.onHand },
    });
  }

  const groups = new Map<AisleId, CombinedShoppingItem[]>();
  for (const combined of combineIngredients(toBuy, options.units)) {
    const sources = combined.lines.map((l) => l.ref);
    const corrected = isAisleId(corrections[combined.foodKey]);
    let aisle = aisleFor(combined.foodKey, corrections);
    if (!corrected && aisle === "produce" && sources.every((s) => TIN_WORDS.test(s.text))) {
      aisle = "tins-jars";
    }
    const item: CombinedShoppingItem = {
      key: `buy:${combined.foodKey}`,
      foodKey: combined.foodKey,
      label: capitalise(combined.label),
      aisle,
      aisleCorrected: corrected,
      onHand: sources.every((s) => s.onHand),
      staple: null,
      sources,
    };
    groups.set(aisle, [...(groups.get(aisle) ?? []), item]);
  }

  const byName = (a: CombinedShoppingItem, b: CombinedShoppingItem) => a.foodKey.localeCompare(b.foodKey);

  const cupboard = combineIngredients(inCupboard, options.units)
    .map((combined) => ({
      key: `cupboard:${combined.foodKey}`,
      foodKey: combined.foodKey,
      label: capitalise(combined.label),
      aisle: aisleFor(combined.foodKey, corrections),
      aisleCorrected: isAisleId(corrections[combined.foodKey]),
      // Shown ticked, never written: removing the staple puts each line back
      // exactly as it was.
      onHand: true,
      staple: stapleOf(combined.lines[0].text),
      sources: combined.lines.map((l) => l.ref),
    }))
    .sort(byName);

  return {
    groups: AISLES.filter((a) => groups.has(a.id))
      .sort((a, b) => aisleOrder(a.id) - aisleOrder(b.id))
      .map((a) => ({ aisle: a.id, label: aisleLabel(a.id), items: groups.get(a.id)!.sort(byName) })),
    cupboard,
  };
}

/** Every to-buy item, flattened in aisle order. */
export function combinedItems(list: CombinedShoppingList): CombinedShoppingItem[] {
  return list.groups.flatMap((g) => g.items);
}

/**
 * The By meal list without the lines a staple covers, for its exports. A meal
 * whose every line is a staple goes too — "(no ingredients listed)" under it
 * would be false — but a meal that never listed any keeps its heading, as it
 * always has. With no staples this returns the same days, so the By meal
 * files are byte-for-byte what they were.
 */
export function daysWithoutStaples<D extends DayInput>(days: readonly D[], staples: readonly StapleLike[]): D[] {
  if (staples.length === 0) return [...days];
  const stapleOf = stapleLineMatcher(staples);
  const out: D[] = [];
  for (const day of days) {
    const meals = day.meals
      .map((meal) => {
        const ingredients = meal.ingredients.filter((ing) => !stapleOf(ing.ingredientText));
        return ingredients.length === 0 && meal.ingredients.length > 0 ? null : { ...meal, ingredients };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
    if (meals.length > 0) out.push({ ...day, meals });
  }
  return out;
}

/** The By meal list with its lines in someone's units, for its exports. */
export function daysInUnits<D extends DayInput>(days: readonly D[], units: UnitSystem): D[] {
  return days.map((day) => ({
    ...day,
    meals: day.meals.map((meal) => ({
      ...meal,
      ingredients: meal.ingredients.map((ing) => ({
        ...ing,
        ingredientText: ingredientLine(ing.ingredientText, { units }),
      })),
    })),
  }));
}

/** "Bolognese · Mon, Curry · Thu, added by hand": where a combined item came from. */
export function sourcesSummary(sources: readonly ShoppingSource[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const s of sources) {
    const part = s.kind === "extra" ? "added by hand" : `${s.recipeName} · ${s.dayLabel}`;
    if (seen.has(part)) continue;
    seen.add(part);
    parts.push(part);
  }
  return capitalise(parts.join(", "));
}
