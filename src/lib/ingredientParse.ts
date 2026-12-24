/**
 * Reading quantities out of free-text ingredient lines.
 *
 * Ingredients stay free text — that is what people type and paste, and the
 * text is always what is stored. This module only works out, when asked, what
 * a line seems to say: "1 1/2 cups plain flour, sifted" is 1.5 of "cup", the
 * food "plain flour". What is built on that:
 *
 *  - scaling a recipe ("serves 4" → 6) and showing it in metric or imperial,
 *    by rewriting its amounts and leaving every other word as typed
 *    (recipeAmounts.ts, with the converting in measures.ts);
 *  - combining a week's shopping list, so "2 onions" and "1 onion" read as
 *    "3 onions" (ingredientCombine.ts);
 *  - matching lines to aisles and pantry staples, by a food key that ignores
 *    quantity, case, plurals and preparation words.
 *
 * It is a heuristic, and is wrong sometimes. Every use of it is built so a
 * wrong reading costs little: a line it cannot read is shown untouched, and
 * the combined list keeps lines it cannot add up as separate parts.
 *
 * Pure and dependency-free, so client components can use it.
 */

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 1 / 2,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅕": 1 / 5,
  "⅖": 2 / 5,
  "⅗": 3 / 5,
  "⅘": 4 / 5,
  "⅙": 1 / 6,
  "⅚": 5 / 6,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};
const FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join("");

export type UnitDimension = "mass" | "volume" | "count";

interface UnitDef {
  /** How the unit is written back out. */
  label: string;
  plural: string;
  dimension: UnitDimension;
  /** Grams or millilitres per one, for mass and volume. */
  toBase?: number;
  /**
   * Which system it belongs to. Metric amounts are written with decimals
   * ("1.5 kg"), the rest with fractions ("1½ cups"). Spoons are in both, and
   * things that are counted in neither.
   */
  system?: "metric" | "imperial";
}

/**
 * Canonical units. Pints, quarts and gallons are left out of the volume
 * conversions on purpose: a British pint is 568 ml and an American one 473, and
 * adding one to millilitres would be wrong for half the people reading the
 * recipe. They are still units, so two pints of milk still add up to two pints.
 * (When someone asks for metric, measures.ts does show quarts and gallons in
 * litres, as only Americans cook in them, and a stick of butter in grams.)
 */
export const UNITS: Record<string, UnitDef> = {
  g: { label: "g", plural: "g", dimension: "mass", toBase: 1, system: "metric" },
  kg: { label: "kg", plural: "kg", dimension: "mass", toBase: 1000, system: "metric" },
  mg: { label: "mg", plural: "mg", dimension: "mass", toBase: 0.001, system: "metric" },
  oz: { label: "oz", plural: "oz", dimension: "mass", toBase: 28.3495, system: "imperial" },
  lb: { label: "lb", plural: "lb", dimension: "mass", toBase: 453.592, system: "imperial" },
  ml: { label: "ml", plural: "ml", dimension: "volume", toBase: 1, system: "metric" },
  cl: { label: "cl", plural: "cl", dimension: "volume", toBase: 10, system: "metric" },
  dl: { label: "dl", plural: "dl", dimension: "volume", toBase: 100, system: "metric" },
  l: { label: "l", plural: "l", dimension: "volume", toBase: 1000, system: "metric" },
  tsp: { label: "tsp", plural: "tsp", dimension: "volume", toBase: 5 },
  tbsp: { label: "tbsp", plural: "tbsp", dimension: "volume", toBase: 15 },
  cup: { label: "cup", plural: "cups", dimension: "volume", toBase: 240, system: "imperial" },
  "fl oz": { label: "fl oz", plural: "fl oz", dimension: "volume", toBase: 29.5735, system: "imperial" },
  pint: { label: "pint", plural: "pints", dimension: "count", system: "imperial" },
  quart: { label: "quart", plural: "quarts", dimension: "count", system: "imperial" },
  gallon: { label: "gallon", plural: "gallons", dimension: "count", system: "imperial" },
  pinch: { label: "pinch", plural: "pinches", dimension: "count" },
  dash: { label: "dash", plural: "dashes", dimension: "count" },
  clove: { label: "clove", plural: "cloves", dimension: "count" },
  can: { label: "can", plural: "cans", dimension: "count" },
  tin: { label: "tin", plural: "tins", dimension: "count" },
  jar: { label: "jar", plural: "jars", dimension: "count" },
  pack: { label: "pack", plural: "packs", dimension: "count" },
  packet: { label: "packet", plural: "packets", dimension: "count" },
  bunch: { label: "bunch", plural: "bunches", dimension: "count" },
  slice: { label: "slice", plural: "slices", dimension: "count" },
  stick: { label: "stick", plural: "sticks", dimension: "count", system: "imperial" },
  sprig: { label: "sprig", plural: "sprigs", dimension: "count" },
  handful: { label: "handful", plural: "handfuls", dimension: "count" },
  head: { label: "head", plural: "heads", dimension: "count" },
  sheet: { label: "sheet", plural: "sheets", dimension: "count" },
  bag: { label: "bag", plural: "bags", dimension: "count" },
  bottle: { label: "bottle", plural: "bottles", dimension: "count" },
  cube: { label: "cube", plural: "cubes", dimension: "count" },
  knob: { label: "knob", plural: "knobs", dimension: "count" },
  stalk: { label: "stalk", plural: "stalks", dimension: "count" },
  fillet: { label: "fillet", plural: "fillets", dimension: "count" },
};

/** Every way a unit is written, lower-cased, to its canonical key. */
const UNIT_ALIASES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  const add = (key: string, ...aliases: string[]) => {
    for (const a of [key, ...aliases]) map[a] = key;
  };
  add("g", "gram", "grams", "gramme", "grammes", "gr", "grs");
  add("kg", "kgs", "kilo", "kilos", "kilogram", "kilograms", "kilogramme", "kilogrammes");
  add("mg", "milligram", "milligrams");
  add("oz", "ounce", "ounces");
  add("lb", "lbs", "pound", "pounds");
  add("ml", "mls", "millilitre", "millilitres", "milliliter", "milliliters");
  add("cl", "centilitre", "centilitres", "centiliter", "centiliters");
  add("dl", "decilitre", "decilitres", "deciliter", "deciliters");
  add("l", "litre", "litres", "liter", "liters", "ltr", "ltrs");
  add("tsp", "tsps", "teaspoon", "teaspoons", "tsp.", "t");
  add("tbsp", "tbsps", "tablespoon", "tablespoons", "tbs", "tbsp.", "tbl", "tbls");
  add("cup", "cups", "c");
  add("fl oz", "fl. oz", "fl.oz", "fluid ounce", "fluid ounces", "floz");
  add("pint", "pints", "pt", "pts");
  add("quart", "quarts", "qt", "qts");
  add("gallon", "gallons", "gal");
  add("pinch", "pinches");
  add("dash", "dashes");
  add("clove", "cloves");
  add("can", "cans");
  add("tin", "tins");
  add("jar", "jars");
  add("pack", "packs");
  add("packet", "packets");
  add("bunch", "bunches");
  add("slice", "slices");
  add("stick", "sticks");
  add("sprig", "sprigs");
  add("handful", "handfuls");
  add("head", "heads");
  add("sheet", "sheets");
  add("bag", "bags");
  add("bottle", "bottles");
  add("cube", "cubes");
  add("knob", "knobs");
  add("stalk", "stalks");
  add("fillet", "fillets");
  return map;
})();

/**
 * Units a capital letter changes. In a lot of American recipes "T" is a
 * tablespoon and "t" a teaspoon — and "C" a cup. Only these single letters are
 * case-sensitive; everything else is matched lower-cased.
 */
const CASE_SENSITIVE_UNITS: Record<string, string> = { T: "tbsp", t: "tsp", C: "cup", c: "cup" };

/** Longest first, so "fl oz" wins over "oz" and "tbsp." over "tbsp". */
function patternFor(aliases: string[]): string {
  return aliases
    .sort((a, b) => b.length - a.length)
    .map((a) => a.replace(/[.]/g, "\\.").replace(/ /g, "\\s*"))
    .join("|");
}

/** Units that measure an amount, rather than count things: what can be converted, or said a second way. */
function isMeasure(unit: string | null): unit is string {
  return unit !== null && (UNITS[unit].toBase !== undefined || unit in ROUGHLY);
}

/** Near enough to tell whether two amounts could be the same one; never shown to anyone. */
const ROUGHLY: Record<string, { dimension: UnitDimension; base: number }> = {
  pint: { dimension: "volume", base: 520 },
  quart: { dimension: "volume", base: 1040 },
  gallon: { dimension: "volume", base: 4160 },
  // Of butter, which is all that is sold and measured by the stick.
  stick: { dimension: "mass", base: 113 },
};

// Single letters are matched separately (CASE_SENSITIVE_UNITS), except g and
// l, which mean only one thing whatever their case.
const ALIASES = Object.keys(UNIT_ALIASES).filter((a) => a.length > 1 || a === "g" || a === "l");
export const UNIT_PATTERN = patternFor(ALIASES);
const MEASURE_PATTERN = patternFor(ALIASES.filter((a) => isMeasure(UNIT_ALIASES[a])));

/** A number as recipes write them. "1 1/2" has to be tried before "1", or the "1" would match on its own. */
export const NUMBER = `(?:\\d+(?:\\s+|-)\\d+[/⁄]\\d+|\\d+[/⁄]\\d+|(?:\\d+(?:[.,]\\d+)?|\\.\\d+)(?:\\s*[${FRACTION_CHARS}])?|[${FRACTION_CHARS}])`;
/** Between two of them: "2–3", "2 to 3", "2 or 3", and "2- to 3-pound". */
export const TO = "\\s*(?:-\\s*to\\b|-|–|—|to\\b|or\\b)\\s*";
const RANGE = `(${NUMBER})(?:${TO}(${NUMBER}))?`;

/** After a unit: the end of the word, and not "2 quart size jars", which is two jars. */
const UNIT_END = "(?![\\p{L}])(?!\\s*-?\\s*sized?\\b)";

/** "2 x " in front of an amount. */
const MULTIPLIER = new RegExp(`^(\\d+)\\s*[x×]\\s*(?=[\\d${FRACTION_CHARS}])`, "iu");
/** The quantity, and a unit glued on ("250g"), after a space, or hyphenated ("8-ounce"), with the full stop of "2 lbs. chicken". */
const LEADING = new RegExp(`${RANGE}(?:\\s*-?\\s*(${UNIT_PATTERN}|[tTcC])${UNIT_END}(?:\\.(?=\\s))?)?`, "iuy");
/** One measured amount: at a place in the text, or the next one in it. */
const PIECE = new RegExp(`\\s*${RANGE}\\s*-?\\s*(${MEASURE_PATTERN})${UNIT_END}`, "iuy");
const NEXT_PIECE = new RegExp(PIECE.source, "giu");
/** "1 (14 oz) can", "1 14-oz can": a size before the thing that is counted. */
const SIZE = new RegExp(`\\s*(?:\\(([^)]*)\\)|(${RANGE}\\s*-?\\s*(?:${MEASURE_PATTERN})(?![\\p{L}])))[\\s-]*`, "iuy");
const LEADING_UNIT = new RegExp(`^(${UNIT_PATTERN})(?![\\p{L}])`, "iu");

const ABOUT = "(?:(?:about|approx(?:imately|\\.)?|around|roughly|generous|scant|~|≈)\\s*)?";
const PLUS = /\s*(?:plus\b|\+|and\b|&)/iuy;
/** What a second way of saying an amount starts with, is separated by, and ends with. */
const ALSO_OPEN = new RegExp(`\\s*(?:(\\()|[/|=]|or\\b)\\s*${ABOUT}`, "iuy");
const ALSO_NEXT = new RegExp(`\\s*(?:[/|=,;]|or\\b)\\s*${ABOUT}`, "iuy");
const ALSO_CLOSE = /\.?\s*\)/uy;

/** Runs a sticky pattern at one place in the text. */
function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** "1 1/2", "1-1/2", "1½", "1,5", "3/4", "½" → a number. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace("⁄", "/");
  if (!s) return null;
  const mixed = s.match(/^(\d+)(?:\s+|-)(\d+)\/(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return den ? Number(mixed[1]) + Number(mixed[2]) / den : null;
  }
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den ? Number(frac[1]) / den : null;
  }
  const glyph = s.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)?\\s*([${FRACTION_CHARS}])$`));
  if (glyph) {
    return (glyph[1] ? Number(glyph[1].replace(",", ".")) : 0) + UNICODE_FRACTIONS[glyph[2]];
  }
  // "1,000 g" is a thousand; "1,5 kg" is one and a half.
  const n = Number(/^\d{1,3},\d{3}$/.test(s) ? s.replace(",", "") : s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** The two ends of a range. "1-½" only looks like one: it is 1½. */
function readRange(low: string, high: string | undefined): { quantity: number; max: number | null } | null {
  const quantity = parseNumber(low);
  if (quantity === null) return null;
  const max = high ? parseNumber(high) : null;
  if (max !== null && max < 1 && quantity >= 1 && Number.isInteger(quantity)) return { quantity: quantity + max, max: null };
  return { quantity, max: max !== null && max > quantity ? max : null };
}

/** The canonical key for a unit as someone wrote it. */
function unitKey(written: string): string | null {
  if (written.length === 1) return CASE_SENSITIVE_UNITS[written] ?? UNIT_ALIASES[written.toLowerCase()] ?? null;
  const lower = written.toLowerCase();
  return UNIT_ALIASES[lower.replace(/\s+/g, " ")] ?? UNIT_ALIASES[lower.replace(/\s+/g, "")] ?? null;
}

/** One number and its unit, and where in the line they are written. */
export interface Piece {
  quantity: number;
  /** The top of a range ("2–3 cups"), when there is one. */
  max: number | null;
  /** Canonical unit key (see UNITS), or null for a plain count. */
  unit: string | null;
  start: number;
  end: number;
}

/** The same amount given again in another measure, and where: the " / 7 oz" of "200 g / 7 oz flour". */
export interface SecondMeasure {
  /** Usually one; "(120 g / 4¼ oz)" is two. Each is the pieces of one amount. */
  amounts: Piece[][];
  start: number;
  end: number;
}

export interface ParsedIngredient {
  /** The line as given. */
  text: string;
  /** The amount, multiplied out ("2 x 400g" is 800), or null if the line has none. */
  quantity: number | null;
  /** The top of a range ("2–3 carrots"), when there is one. */
  quantityMax: number | null;
  /** Canonical unit key (see UNITS), or null for a plain count ("3 eggs"). */
  unit: string | null;
  /** The food as written, without quantity, unit or trailing preparation. */
  food: string;
  /** What comes after a comma or in brackets: "finely chopped". */
  preparation: string | null;
  /** The food reduced to something lines can be matched on; see foodKey. */
  foodKey: string;
  /** The "2 x" multiplier, when the line had one. */
  multiplier: number | null;
  /**
   * The amount as it is written, for rewriting it: one piece, or two for
   * "2 lb 4 oz" and "1 cup plus 2 tbsp". For "2 x 400g" it is the 400 g.
   * Empty when the line has no amount to rewrite. Places are in tidyLine(text).
   */
  amount: Piece[];
  /** The same amount in other measures, when the recipe gives them. */
  also: SecondMeasure[];
  /** Where the unit is when a size comes between it and the number: the "can" of "2 (14 oz) can". */
  unitAt: { start: number; end: number } | null;
}

/** A line with its spaces evened out, and without the invisible ones web pages leave behind. */
export function tidyLine(text: string): string {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Words describing how a food is prepared or what size it is. Dropped from the
 * food key, so "1 large onion, chopped" and "2 onions" are the same food, but
 * left in what the person sees.
 */
const PREP_WORDS = new Set(
  (
    "chopped diced minced sliced grated shredded crushed peeled cubed halved quartered " +
    "finely roughly thinly thickly coarsely freshly fresh large small medium big " +
    "ripe whole trimmed rinsed drained softened melted beaten cooked uncooked raw " +
    "boneless skinless lean extra virgin optional heaped level generous good quality " +
    "about approx approximately roughly few some of to taste for serving garnish " +
    "frying greasing dusting drizzling brushing"
  ).split(" ")
);

/** "tomatoes" → "tomato", "berries" → "berry", "eggs" → "egg"; leaves "hummus", "glass", "couscous". */
export function singularize(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (/(ss|us|is|ous)$/.test(w)) return w;
  if (/ies$/.test(w)) return w.slice(0, -3) + "y";
  if (/(oes|ches|shes|xes|sses|zes)$/.test(w)) return w.slice(0, -2);
  if (/ves$/.test(w) && !/(olives|chives|cloves|endives)$/.test(w)) return w.slice(0, -3) + "f";
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/**
 * The food reduced to a matching key: lower case, no punctuation, no
 * preparation or size words, each word singular. "Large Red Onions" →
 * "red onion". Used for combining shopping lines, aisles and staples.
 */
export function foodKey(food: string): string {
  return food
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w && !PREP_WORDS.has(w))
    .map(singularize)
    .join(" ")
    .trim();
}

/** A unit word at the start of `s`, as a canonical key, and how long it was. */
function leadingUnit(s: string): { unit: string; length: number } | null {
  const m = s.match(LEADING_UNIT);
  const unit = m && unitKey(m[1]);
  return unit ? { unit, length: m[0].length } : null;
}

/** Containers a pack size is written before: "2 x 400g tins tomatoes". */
const CONTAINER_UNITS = new Set(["can", "tin", "jar", "pack", "packet", "bag", "bottle"]);

/** A measured amount written at `at`: "7 oz". */
function pieceAt(line: string, at: number): Piece | null {
  return toPiece(matchAt(PIECE, line, at));
}

function toPiece(m: RegExpExecArray | null): Piece | null {
  const range = m && readRange(m[1], m[2]);
  const unit = m && unitKey(m[3]);
  if (!m || !range || !unit) return null;
  const end = m.index + m[0].length;
  // "2 oz. of butter": the full stop is the unit's, unless a sentence ends there.
  const stop = /^\.\s+[\p{Ll}\p{N}(]/u.test(m.input.slice(end, end + 4)) ? 1 : 0;
  return { ...range, unit, start: end - m[0].trimStart().length, end: end + stop };
}

/** `first`, with whatever is added to it: "2 lb 4 oz", "1 cup plus 2 tbsp". */
function withMore(line: string, first: Piece): Piece[] {
  const pieces = [first];
  for (;;) {
    const last = pieces[pieces.length - 1];
    const plus = matchAt(PLUS, line, last.end);
    const next = pieceAt(line, last.end + (plus?.[0].length ?? 0));
    const adds = plus ? last.unit !== null && canAdd(last.unit, next?.unit) : last.unit === "lb" && next?.unit === "oz";
    if (!next || !adds) return pieces;
    pieces.push(next);
  }
}

function canAdd(a: string, b: string | null | undefined): boolean {
  const [x, y] = [UNITS[a], b ? UNITS[b] : undefined];
  return x.toBase !== undefined && y?.toBase !== undefined && x.dimension === y.dimension;
}

/** The pieces of one amount added together, in the first one's unit. */
export function sumPieces(pieces: Piece[]): { quantity: number; max: number | null; unit: string | null } {
  const [first] = pieces;
  const each = (p: Piece) => (p === first ? 1 : UNITS[p.unit!].toBase! / UNITS[first.unit!].toBase!);
  const total = (read: (p: Piece) => number) => pieces.reduce((sum, p) => sum + read(p) * each(p), 0);
  return {
    quantity: total((p) => p.quantity),
    max: pieces.some((p) => p.max !== null) ? total((p) => p.max ?? p.quantity) : null,
    unit: first.unit,
  };
}

/**
 * Whether two measures could be of one amount: a cup and 8 oz could, a pound
 * and 6 oz can't. Between weight and volume, whether any food is that heavy.
 */
function couldBeSame(a: Piece[], b: Piece[]): boolean {
  const [x, y] = [a, b].map((pieces) => {
    const { quantity, unit } = sumPieces(pieces);
    const { dimension, toBase } = UNITS[unit!];
    const per = toBase !== undefined ? { dimension, base: toBase } : ROUGHLY[unit!];
    return { dimension: per.dimension, base: quantity * per.base };
  });
  if (x.dimension === y.dimension) return x.base / y.base > 0.6 && x.base / y.base < 1.6;
  const [mass, volume] = x.dimension === "mass" ? [x, y] : [y, x];
  return mass.base / volume.base > 0.02 && mass.base / volume.base < 4;
}

/** "/ 7 oz", "(240 ml)" or "(120 g / 4¼ oz)" at `at`: only amounts, so not "(about 150g each)". */
function secondMeasureAt(line: string, at: number, amount: Piece[]): SecondMeasure | null {
  const open = matchAt(ALSO_OPEN, line, at);
  if (!open) return null;
  const amounts: Piece[][] = [];
  let end = at;
  for (let next: RegExpExecArray | null = open; next; next = matchAt(ALSO_NEXT, line, end)) {
    const first = pieceAt(line, next.index + next[0].length);
    if (!first) break;
    const pieces = withMore(line, first);
    if (first.unit === amount[0].unit || !couldBeSame(amount, pieces)) return null;
    amounts.push(pieces);
    end = pieces[pieces.length - 1].end;
  }
  if (amounts.length === 0) return null;
  if (open[1]) {
    const close = matchAt(ALSO_CLOSE, line, end);
    if (!close) return null;
    end += close[0].length;
  }
  return { amounts, start: at, end };
}

/** Straight after it: "200 g / 7 oz flour", "1 cup (240 ml) milk". */
function measuresBeside(text: string, amount: Piece[]): SecondMeasure[] {
  const found: SecondMeasure[] = [];
  let at = endOf(amount);
  for (let next = secondMeasureAt(text, at, amount); next; next = secondMeasureAt(text, at, amount)) {
    found.push(next);
    at = next.end;
  }
  return found;
}

/**
 * Or, in an ingredient line, in brackets after the food: "6 oz cheddar,
 * shredded (about 2 cups)". Not past another number, which is then what the
 * brackets are about: "1 cup sugar, plus ¼ cup (50 g) for the top".
 */
function secondMeasures(line: string, amount: Piece[]): SecondMeasure[] {
  const beside = measuresBeside(line, amount);
  if (beside.length > 0) return beside;
  const after = endOf(amount);
  for (let open = line.indexOf("(", after); open !== -1; open = line.indexOf("(", open + 1)) {
    if (/[\p{N}+]|\b(?:plus|extra|more)\b/iu.test(line.slice(after, open))) break;
    const next = secondMeasureAt(line, line[open - 1] === " " ? open - 1 : open, amount);
    if (next) return [next];
  }
  return [];
}

/** Where the last piece of an amount ends. */
export function endOf(amount: Piece[]): number {
  return amount[amount.length - 1].end;
}

/** Every measured amount in running text: "whisk 2 cups flour into 1 quart milk" has two. */
export function findAmounts(text: string, from = 0): { amount: Piece[]; also: SecondMeasure[] }[] {
  const found: { amount: Piece[]; also: SecondMeasure[] }[] = [];
  NEXT_PIECE.lastIndex = from;
  for (let m = NEXT_PIECE.exec(text); m; m = NEXT_PIECE.exec(text)) {
    const first = toPiece(m);
    // Not the end of a longer number or a name: "B12 g".
    if (!first || /[\p{L}\p{N}.,/⁄]/u.test(text[first.start - 1] ?? "")) continue;
    const amount = withMore(text, first);
    const also = measuresBeside(text, amount);
    found.push({ amount, also });
    NEXT_PIECE.lastIndex = also.length > 0 ? also[also.length - 1].end : endOf(amount);
  }
  return found;
}

/** Reads one ingredient line. Never throws; a line it cannot read has quantity null. */
export function parseIngredient(text: string): ParsedIngredient {
  let line = tidyLine(text);
  // "a pinch of salt", "a cup of milk": "a" is one, but only before a unit.
  // "a little oil" and "a few leaves" stay without an amount.
  const article = line.match(/^(an?)\s+/i);
  if (article && leadingUnit(line.slice(article[0].length))) {
    // Padded to the article's length, so places in this line are still places
    // in the text the caller has (recipeAmounts.ts relies on it).
    line = "1".padEnd(article[1].length, " ") + line.slice(article[1].length);
  }
  // "Pinch of salt", "Handful of basil": a unit with no number is one of it.
  // Read that way for combining, but with no amount to rewrite, so scaling
  // leaves the line alone — a pinch doubled is still a pinch.
  let impliedOne = false;
  const bare = article ? null : leadingUnit(line);
  if (bare && /^\s+of\s/i.test(line.slice(bare.length))) {
    line = "1 " + line;
    impliedOne = true;
  }

  const times = line.match(MULTIPLIER);
  const start = times ? times[0].length : 0;
  const match = matchAt(LEADING, line, start);
  const range = match && readRange(match[1], match[2]);

  let quantity: number | null = null;
  let quantityMax: number | null = null;
  let unit: string | null = null;
  let multiplier: number | null = null;
  let amount: Piece[] = [];
  let also: SecondMeasure[] = [];
  let unitAt: ParsedIngredient["unitAt"] = null;
  let rest = line;
  let preparation: string | null = null;

  if (match && range) {
    multiplier = times ? Number(times[1]) : null;
    unit = match[3] ? unitKey(match[3]) : null;
    let end = start + match[0].length;
    amount = [{ ...range, unit, start, end }];
    if (isMeasure(unit)) {
      amount = withMore(line, amount[0]);
      also = secondMeasures(line, amount);
      end = endOf(amount);
    } else if (!unit) {
      // "1 (14 oz) can coconut milk", "1 14-oz can coconut milk".
      const size = matchAt(SIZE, line, end);
      const sized = size && leadingUnit(line.slice(end + size[0].length));
      if (size && sized && (size[1] !== undefined || CONTAINER_UNITS.has(sized.unit))) {
        unit = sized.unit;
        preparation = (size[1] ?? size[2]).trim() || null;
        unitAt = { start: end + size[0].length, end: end + size[0].length + sized.length };
        end = unitAt.end;
      }
    }
    const total = sumPieces(amount);
    quantity = total.quantity * (multiplier ?? 1);
    quantityMax = total.max !== null ? total.max * (multiplier ?? 1) : null;
    // What is left is the food, without the amount said a second time.
    rest = also
      .reduceRight((left, a) => left.slice(0, a.start - end) + " " + left.slice(a.end - end), line.slice(end))
      .replace(/\s+/g, " ")
      .trim();
  }

  // "2 x 400g tins chopped tomatoes": the amount is 800 g; "tins" is how it
  // comes, not what it is, and would otherwise keep it from matching "tomatoes".
  if (isMeasure(unit)) {
    const container = leadingUnit(rest);
    if (container && CONTAINER_UNITS.has(container.unit)) rest = rest.slice(container.length).trim();
  }
  // "of" after a unit: "2 cups of flour", "a pinch of salt".
  rest = rest.replace(/^of\s+/i, "");
  // A leading "x" left by "2 x eggs".
  rest = rest.replace(/^[x×]\s+/i, "");

  const paren = rest.match(/\(([^)]*)\)/);
  const comma = rest.indexOf(",");
  let food = rest;
  if (comma > 0) {
    preparation = rest.slice(comma + 1).replace(/^[\s,]+/, "").trim() || null;
    food = rest.slice(0, comma).trim();
  }
  if (paren && food.includes(paren[0])) {
    food = food.replace(paren[0], "").replace(/\s+/g, " ").trim();
    preparation = [paren[1].trim(), preparation].filter(Boolean).join(", ") || null;
  }
  if (!food) food = rest || line;

  return {
    text,
    quantity,
    quantityMax,
    unit,
    food,
    preparation,
    foodKey: foodKey(food) || foodKey(line),
    multiplier,
    amount: impliedOne ? [] : amount,
    also: impliedOne ? [] : also,
    unitAt: impliedOne ? null : unitAt,
  };
}

const NICE_FRACTIONS: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [3 / 8, "⅜"],
  [1 / 2, "½"],
  [5 / 8, "⅝"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];

/**
 * A quantity as a person would write it: "1½" for cups and spoons and plain
 * counts, "1.5" for metric units, whole numbers above 10 of either, since
 * nobody measures 237.4 g of anything.
 */
export function formatQuantity(value: number, unit: string | null = null): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (unit && UNITS[unit]?.system === "metric") {
    if (value >= 100) return String(Math.round(value / 5) * 5);
    if (value >= 10) return String(Math.round(value));
    return String(Math.round(value * 10) / 10);
  }
  return value >= 10 ? String(Math.round(value)) : fractionText(value);
}

/** "1½", "⅔", "3": to the nearest fraction a measuring cup or a set of spoons has. */
export function fractionText(value: number): string {
  const whole = Math.floor(value);
  const frac = value - whole;
  if (frac < 1 / 16) return String(whole || (value > 0 ? "⅛" : "0"));
  if (frac > 15 / 16) return String(whole + 1);
  let best = NICE_FRACTIONS[0];
  for (const candidate of NICE_FRACTIONS) {
    if (Math.abs(candidate[0] - frac) < Math.abs(best[0] - frac)) best = candidate;
  }
  return `${whole > 0 ? whole : ""}${best[1]}`;
}

/** Whether an amount takes a plural: more than one of it, once it is rounded to be shown. */
export function isPlural(quantity: number): boolean {
  return quantity >= 1 + 1 / 16;
}

/** "cup" or "cups", as the amount needs. Metric units never change. */
export function unitLabel(unit: string, quantity: number): string {
  const def = UNITS[unit];
  if (!def) return unit;
  return isPlural(quantity) ? def.plural : def.label;
}
