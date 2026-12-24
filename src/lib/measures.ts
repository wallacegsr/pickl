import { comesInSticks, gramsPerCup, isLiquid } from "@/lib/cupWeights";
import { fractionText, isPlural, sumPieces, unitLabel, UNITS, type Piece, type SecondMeasure } from "@/lib/ingredientParse";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * Turning amounts, oven temperatures and sizes from one system into the other,
 * rounded to what a cook would measure rather than what a calculator says: a
 * pound is 450 g, 350°F is 180°C and a 9-inch tin is 23 cm, as cookbooks print
 * them. Finding them in a recipe's text is recipeAmounts.ts.
 *
 * Weights stay weights. Cups of flour, sugar and the like become grams
 * (cupWeights.ts), and cups of anything poured millilitres; a cup of spinach
 * keeps its cup, with the millilitres beside it. Grams never become cups: that
 * would swap a sure amount for a guess. Spoons are in both systems and stay,
 * and so does anything with no close measure on the other side.
 */

/** The system being converted to. */
export type Target = Exclude<UnitSystem, "original">;

/** Which food an amount is of, and the line it is in, for "1 cup cheddar, grated". */
export interface Food {
  name: string;
  line: string;
}

const OUNCE = UNITS.oz.toBase!;
const FLUID_OUNCE = UNITS["fl oz"].toBase!;
const CUP = UNITS.cup.toBase!;
/** American ones: nobody else has cooked in them for a long time. */
const QUART = 946.353;
const GALLON = 4 * QUART;
/** Of butter. */
const STICK = 113.4;

/** Steps to round to, coarsest first, each with how close it has to come. */
type Steps = [step: number, within: number][];

/** `value` to the first step that comes close enough: 907 → 900. Null when none does. */
function round(value: number, steps: Steps): number | null {
  for (const [step, within] of steps) {
    const rounded = Math.round(value / step) * step;
    if (rounded > 0 && Math.abs(rounded - value) <= value * within) return rounded;
  }
  return null;
}

const evenly = (within: number, ...steps: number[]): Steps => steps.map((step) => [step, within]);
// From 100 up always to a 5, since nobody weighs out 123 g of anything.
const GRAMS: Steps = [...evenly(0.015, 100, 50, 25, 10), [5, 0.025], [1, 0.015], [0.5, 0.2]];
const MILLILITRES: Steps = [...evenly(0.015, 100, 50, 10), [5, 0.025], [1, 0.2]];
/** From about a kilo or a litre up, where nobody weighs out the odd 20 g. */
const KILOS: Steps = evenly(0.025, 250, 100, 50);
const LITRES: Steps = evenly(0.025, 100, 50);
const OUNCES: Steps = [[1, 0.03], [1 / 2, 0.03], [1 / 4, 0.045], [1 / 8, 0.065]];
// Just over 2%, so a kilo is 2 lb 4 oz and 500 g is 1 lb 2 oz, as British cookbooks print them.
const POUNDS_IN_OUNCES: Steps = [...evenly(0.021, 16, 8, 4), [1, 0.05]];
const CUPS: Steps = [[1, 0.045], [1 / 2, 0.045], [1 / 3, 0.045], [1 / 4, 0.045]];
const FLUID_OUNCES: Steps = [[1, 0.03], [1 / 2, 0.065]];

const decimal = (value: number) => String(Math.round(value * 100) / 100);

/** In the smaller unit, or from close to 1,000 of it up, the larger. */
function metric(value: number, small: [Steps, string], large: [Steps, string]): string | null {
  const thousands = value >= 975;
  const [steps, unit] = thousands ? large : small;
  const rounded = round(value, steps);
  return rounded === null ? null : `${decimal(thousands ? rounded / 1000 : rounded)} ${unit}`;
}
const grams = (g: number) => metric(g, [GRAMS, "g"], [KILOS, "kg"]);
const millilitres = (ml: number) => metric(ml, [MILLILITRES, "ml"], [LITRES, "l"]);

function ounces(g: number): string | null {
  const oz = round(g / OUNCE, OUNCES);
  if (oz === null) return null;
  if (oz < 16) return `${fractionText(oz)} oz`;
  const whole = round(g / OUNCE, POUNDS_IN_OUNCES)!;
  return `${Math.floor(whole / 16)} lb${whole % 16 ? ` ${whole % 16} oz` : ""}`;
}

function fluidOunces(ml: number): string | null {
  const oz = round(ml / FLUID_OUNCE, FLUID_OUNCES);
  return oz === null ? null : `${fractionText(oz)} fl oz`;
}

/** In the cups and spoons someone has, or fluid ounces when it falls between them: 100 ml is 3½ fl oz. */
function cups(ml: number): string | null {
  if (ml < 14) {
    const tsp = round(ml / 5, [[1, 0.05], [1 / 2, 0.05], [1 / 4, 0.1]]);
    return tsp === null ? null : `${fractionText(tsp)} tsp`;
  }
  if (ml < 58) {
    const tbsp = round(ml / 15, [[1, 0.03], [1 / 2, 0.03]]);
    if (tbsp === null && ml < 27) return `${Math.round(ml / 5)} tsp`;
    return `${fractionText(tbsp ?? round(ml / 15, [[1 / 3, 1]])!)} tbsp`;
  }
  if (ml > 16 * CUP) return `${fractionText(round(ml / QUART, [[1, 0.02], [1 / 4, 1]])!)} quarts`;
  const whole = round(ml / CUP, CUPS);
  if (whole === null) return fluidOunces(ml);
  return `${fractionText(whole)} ${unitLabel("cup", whole)}`;
}

/** Whether an amount has to be converted to be in `to`. Spoons don't, or anything that is counted. */
export function needsConverting(pieces: Piece[], to: Target): boolean {
  return pieces.some(({ unit }) => unit !== null && UNITS[unit].system !== undefined && UNITS[unit].system !== to);
}

/** Whether an amount is in `to` already, and not only in spoons. */
export function isIn(pieces: Piece[], to: Target): boolean {
  return !needsConverting(pieces, to) && pieces.some(({ unit }) => unit !== null && UNITS[unit].system === to);
}

/** An amount in grams or millilitres. */
export interface BaseAmount {
  dimension: "mass" | "volume";
  low: number;
  /** The top of a range, when it is one. */
  high: number | null;
}

/** Null when it can't be said: how much a clove is, or whose pint, British or American. */
export function inBaseUnits(pieces: Piece[], food: Food, to: Target): BaseAmount | null {
  const { quantity, max, unit } = sumPieces(pieces);
  const of = (dimension: BaseAmount["dimension"], each: number): BaseAmount => ({
    dimension,
    low: quantity * each,
    high: max === null ? null : max * each,
  });
  if (unit === null) return null;
  if (unit === "stick") return comesInSticks(food.name) ? of("mass", STICK) : null;
  const { dimension, system, toBase } = UNITS[unit];
  if (dimension === "mass") return of("mass", toBase!);
  const ml = unit === "quart" ? QUART : unit === "gallon" ? GALLON : toBase;
  if (ml === undefined) return null;
  const weight = to === "metric" && system === "imperial" ? gramsPerCup(food.name, food.line) : null;
  return weight === null ? of("volume", ml) : of("mass", (weight * ml) / CUP);
}

/** "450 g" to "900 g" is "450–900 g"; "900 g" to "1.35 kg", or anything in pounds and ounces, is said in full. */
function span(low: string, high: string): string {
  if (low === high) return low;
  const split = low.indexOf(" ");
  const unit = low.slice(split);
  const same = !/\d/.test(unit) && unit.replace(/s$/, "") === high.slice(high.indexOf(" ")).replace(/s$/, "");
  return same ? `${low.slice(0, split)}–${high}` : `${low}–${high}`;
}

/** An amount written out in `to`, or null when nothing comes close. `packed` is for what a tin or a bottle holds. */
export function writeAmount({ dimension, low, high }: BaseAmount, to: Target, packed = false): string | null {
  const write =
    to === "metric" ? (dimension === "mass" ? grams : millilitres) : dimension === "mass" ? ounces : packed ? fluidOunces : cups;
  const from = write(low);
  const upTo = high === null ? from : write(high);
  return from && upTo && span(from, upTo);
}

/**
 * Whether a converted amount goes beside the one it came from rather than in
 * its place: "2 cups (480 ml) spinach", since nobody measures leaves in a jug.
 */
export function staysInCups(pieces: Piece[], amount: BaseAmount, food: Food, to: Target): boolean {
  return to === "metric" && amount.dimension === "volume" && pieces[0].unit !== "fl oz" && !isLiquid(food.name);
}

/**
 * Which way of saying an amount to go by when a recipe gives several: its own
 * figure in the units wanted, else its own weight, else the first that can be
 * converted. Null when none can.
 */
export function bestFigure(amount: Piece[], also: SecondMeasure[], food: Food, to: Target): Piece[] | null {
  const all = [amount, ...also.flatMap((a) => a.amounts)];
  const own = all.find((pieces) => isIn(pieces, to));
  if (own) return own;
  const known = all.filter((pieces) => inBaseUnits(pieces, food, to));
  return known.find((pieces) => isWeight(pieces) && !countsFluidOunces(pieces, all, food)) ?? known[0] ?? null;
}

function isWeight([{ unit }]: Piece[]): boolean {
  return unit === "stick" || (unit !== null && UNITS[unit].dimension === "mass");
}

/** "1 cup (8 oz) milk": eight to the cup are fluid ounces, whatever the food weighs. */
function countsFluidOunces(ounces: Piece[], all: Piece[][], food: Food): boolean {
  if (ounces[0].unit !== "oz") return false;
  const volumes = all.map((pieces) => inBaseUnits(pieces, food, "imperial"));
  const volume = volumes.find((base) => base?.dimension === "volume");
  if (!volume) return false;
  const perCup = (sumPieces(ounces).quantity / volume.low) * CUP;
  return perCup > 7.7 && perCup < 8.3;
}

/** Oven temperatures to what an oven is marked with, and the rest, which are for meat and sugar, exactly. */
export function toCelsius(fahrenheit: number): number {
  const exact = ((fahrenheit - 32) * 5) / 9;
  if (fahrenheit >= 225 && fahrenheit % 25 === 0) return Math.round(exact / 10) * 10;
  return fahrenheit >= 300 ? Math.round(exact / 5) * 5 : Math.round(exact);
}

export function toFahrenheit(celsius: number): number {
  const exact = (celsius * 9) / 5 + 32;
  if (celsius < 120) return Math.round(exact);
  const marked = Math.round(exact / 25) * 25;
  return Math.abs(marked - exact) <= 8 ? marked : Math.round(exact / 5) * 5;
}

/** "25°F lower" is about 15°C lower: a difference, so the 32 stays out of it. */
export function degreesApart(difference: number, to: Target): number {
  const exact = to === "metric" ? (difference * 5) / 9 : (difference * 9) / 5;
  return exact >= 10 ? Math.round(exact / 5) * 5 : Math.round(exact);
}

/** How the numbers of a size go together: "9 x 13", or "2 to 3". */
export type Joined = "by" | "to";

const CENTIMETRES: Steps = [[5, 0.02], [1, 0.02], [1 / 2, 0.05], [1 / 10, 1]];
const INCHES: Steps = [[1, 0.03], [1 / 2, 0.03], [1 / 4, 1]];

export function toCentimetres(inches: number[], joined: Joined): string {
  // Under a centimetre is in millimetres, and so is a range that starts there.
  const small = (inch: number) => inch * 2.54 < 0.95;
  const mm = (inch: number) => `${Math.round(inch * 25.4)} mm`;
  const cm = (inch: number) => `${decimal(round(inch * 2.54, CENTIMETRES)!)} cm`;
  if (joined === "to") return inches.map(small(inches[0]) ? mm : cm).reduce(span);
  const sizes = inches.map((inch) => (small(inch) ? mm(inch) : cm(inch)));
  const same = sizes.every((size) => size.slice(-2) === sizes[0].slice(-2));
  return sizes.map((size, i) => (same && i < sizes.length - 1 ? size.slice(0, -3) : size)).join(" x ");
}

/** The numbers alone, "8 x 12", since what follows decides between "8-inch tin" and "8 inches wide". */
export function toInches(centimetres: number[], joined: Joined): { text: string; plural: boolean } {
  const sizes = centimetres.map((cm) => {
    const inch = cm / 2.54;
    return inch < 1 ? Math.max(1, Math.round(inch * 8)) / 8 : round(inch, INCHES)!;
  });
  const written = sizes.map(fractionText).filter((size, i, all) => joined === "by" || size !== all[i - 1]);
  return { text: written.join(joined === "by" ? " x " : "–"), plural: isPlural(Math.max(...sizes)) };
}
