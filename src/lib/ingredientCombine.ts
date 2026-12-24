import { gramsPerCup } from "@/lib/cupWeights";
import {
  formatQuantity,
  parseIngredient,
  sumPieces,
  unitLabel,
  UNITS,
  type ParsedIngredient,
  type Piece,
} from "@/lib/ingredientParse";
import { bestFigure, inBaseUnits, isIn, needsConverting, staysInCups, writeAmount, type Food } from "@/lib/measures";
import { agreeFood } from "@/lib/recipeAmounts";
import type { UnitSystem } from "@/lib/unitSystem";

/** One ingredient line on its way into a combined list, with whatever the caller wants carried along. */
export interface MergeInput<T> {
  text: string;
  ref: T;
  /** Typed onto the list by someone, rather than from a recipe. */
  byHand?: boolean;
}

export interface CombinedIngredient<T> {
  foodKey: string;
  /** "3 onions", "550 g + 2 tbsp butter", "Salt". What to show. */
  label: string;
  /** The food as the first line wrote it. */
  food: string;
  /** Every line that went into this, in the order given. */
  lines: { text: string; ref: T; parsed: ParsedIngredient }[];
}

/** What has been added up so far in one dimension, or in one unit that can't be converted. */
interface Total {
  dimension: "mass" | "volume" | null;
  /** Grams or millilitres, or how many of `unit`. */
  amount: number;
  /** The amounts as the recipes have them, for the units they are in. */
  pieces: Piece[];
}

/**
 * Adds up a list of ingredient lines by food. Lines whose amounts share a
 * dimension (grams and kilos, teaspoons and cups) are converted and summed;
 * different dimensions stay as separate parts of the same item ("500 g + 1
 * cup flour") rather than being forced together with a guessed density.
 *
 * With `units`, each amount is converted before it is added, so cups of flour
 * in one recipe and grams in another do become one total in metric. What was
 * only typed on by hand stays the way it was typed.
 *
 * Order is the order each food first appears, so a list still reads roughly
 * in the order of the week.
 */
export function combineIngredients<T>(inputs: MergeInput<T>[], units: UnitSystem = "original"): CombinedIngredient<T>[] {
  const byKey = new Map<string, CombinedIngredient<T> & { byHand: boolean }>();
  for (const { text, ref, byHand = false } of inputs) {
    const parsed = parseIngredient(text);
    const key = parsed.foodKey || text.toLowerCase().trim();
    const item = byKey.get(key) ?? { foodKey: key, label: "", food: parsed.food, lines: [], byHand: true };
    item.lines.push({ text, ref, parsed });
    item.byHand &&= byHand;
    byKey.set(key, item);
  }

  return [...byKey.values()].map(({ byHand, ...item }) => {
    const system = byHand ? "original" : units;
    const totals = addUp(item.lines, system);
    const food = foodName(item.lines, totals);
    const amounts = totals.map((total) => write(total, food, system)).join(" + ");
    const andMore = amounts && item.lines.some((l) => l.parsed.quantity === null) ? ", and more" : "";
    return { ...item, food, label: `${amounts} ${food}${andMore}`.trim() };
  });
}

function addUp(lines: { text: string; parsed: ParsedIngredient }[], units: UnitSystem): Total[] {
  const totals = new Map<string, Total>();
  for (const { text, parsed } of lines) {
    if (parsed.quantity === null) continue;
    const { key, dimension, amount, pieces } = toAdd(text, parsed, units);
    const total = totals.get(key) ?? { dimension, amount: 0, pieces: [] };
    total.amount += amount;
    total.pieces.push(...pieces);
    totals.set(key, total);
  }

  // Two spoons of butter join the 200 g of it, now that a cup of butter has a weight.
  const [mass, volume] = [totals.get("mass"), totals.get("volume")];
  const perCup = units === "metric" && mass && volume ? weightOf(lines) : null;
  if (mass && volume && perCup && !needsConverting(volume.pieces, "metric")) {
    mass.amount += (volume.amount / UNITS.cup.toBase!) * perCup;
    totals.delete("volume");
  }
  return [...totals.values()];
}

function weightOf(lines: { text: string; parsed: ParsedIngredient }[]): number | null {
  for (const { text, parsed } of lines) {
    const grams = gramsPerCup(parsed.food, text);
    if (grams !== null) return grams;
  }
  return null;
}

/** What one line adds, and to which total. A range is bought at its top: "2–3 carrots" goes on the list as 3. */
function toAdd(text: string, parsed: ParsedIngredient, units: UnitSystem): Total & { key: string } {
  let { unit, amount: given } = parsed;
  let amount = parsed.quantityMax ?? parsed.quantity!;
  if (units !== "original" && parsed.amount.length > 0) {
    const food: Food = { name: parsed.food, line: text };
    const best = bestFigure(parsed.amount, parsed.also, food, units);
    const base = best && needsConverting(best, units) ? inBaseUnits(best, food, units) : null;
    const packs = parsed.multiplier ?? 1;
    if (best && base) {
      const { dimension, low, high } = base;
      return { key: dimension, dimension, amount: (high ?? low) * packs, pieces: best };
    }
    if (best) {
      given = best;
      const own = sumPieces(best);
      unit = own.unit;
      amount = (own.max ?? own.quantity) * packs;
    }
  }
  // "⅓ cup plus 2 tbsp" is in both, so the total can be shown in either.
  const pieces = given.length > 1 ? given : [{ quantity: amount, max: null, unit, start: 0, end: 0 }];
  const { dimension, toBase } = unit ? UNITS[unit] : {};
  return toBase === undefined || !dimension || dimension === "count"
    ? { key: `unit:${unit ?? ""}`, dimension: null, amount, pieces }
    : { key: dimension, dimension, amount: amount * toBase, pieces };
}

/**
 * The plainest way any line wrote it ("onion" over "large onion"), preferring
 * lines that had an amount, since "Sugar" on its own line is usually a
 * capitalised afterthought. Then made to agree with the total: three single
 * lemons are "3 lemons".
 */
function foodName(lines: { parsed: ParsedIngredient }[], totals: Total[]): string {
  const words = (l: { parsed: ParsedIngredient }) => l.parsed.food.split(/\s+/).length;
  const quantified = lines.filter((l) => l.parsed.quantity !== null);
  const { parsed } = (quantified.length > 0 ? quantified : lines).reduce((best, l) => (words(l) < words(best) ? l : best));
  const count = totals.find((t) => t.dimension === null && t.pieces[0].unit === null);
  if (!count || parsed.unit !== null || parsed.quantity === null) return parsed.food;
  return agreeFood(parsed.food, parsed.quantityMax ?? parsed.quantity, count.amount);
}

function write(total: Total, food: string, units: UnitSystem): string {
  const plain = writePlainly(total);
  const { dimension, amount, pieces } = total;
  if (dimension === null || units === "original" || !needsConverting(pieces, units)) return plain;
  const base = { dimension, low: amount, high: null };
  const converted = writeAmount(base, units);
  if (!converted) return plain;
  // "3 cups (720 ml) spinach", unless a recipe gave some of it in millilitres.
  const beside = staysInCups(pieces, base, { name: food, line: food }, units) && !pieces.some((p) => isIn([p], units));
  return beside ? `${plain} (${converted})` : converted;
}

/** In the units the recipes use: the only one, or the largest that comes to 1 or more, so 1 tbsp + 1 tsp is "1⅓ tbsp". */
function writePlainly({ dimension, amount, pieces }: Total): string {
  if (dimension === null) {
    const { unit } = pieces[0];
    return unit ? `${formatQuantity(amount, unit)} ${unitLabel(unit, amount)}` : formatQuantity(amount);
  }
  const unit = displayUnit([...new Set(pieces.map((p) => p.unit!))], amount);
  const quantity = amount / UNITS[unit].toBase!;
  return `${formatQuantity(quantity, unit)} ${unitLabel(unit, quantity)}`;
}

/** Under a whole cup, the ones there are measures for: 8 tbsp is better said as ½ cup, but 10 tbsp isn't as ⅝. */
const PART_CUPS = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];

function displayUnit(units: string[], base: number): string {
  // 2800 g reads better as 2.8 kg, and 1000 ml as 1 l.
  if (base >= 1000 && units.every((u) => u === "g" || u === "kg")) return "kg";
  if (base >= 1000 && units.every((u) => u === "ml" || u === "l" || u === "cl" || u === "dl")) return "l";
  const largestFirst = units.sort((a, b) => UNITS[b].toBase! - UNITS[a].toBase!);
  const fits = (unit: string) => {
    const amount = base / UNITS[unit].toBase!;
    return amount >= 1 || (unit === "cup" && PART_CUPS.some((part) => Math.abs(amount - part) < 0.02));
  };
  return largestFirst.find(fits) ?? largestFirst[largestFirst.length - 1];
}
