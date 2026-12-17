/**
 * Reading quantities out of free-text ingredient lines.
 *
 * Ingredients stay free text — that is what people type and paste, and the
 * text is always what is shown and stored. This module only works out, when
 * asked, what a line seems to say: "1 1/2 cups plain flour, sifted" is 1.5 of
 * "cup", the food "plain flour". Three things are built on that:
 *
 *  - scaling a recipe ("serves 4" → 6) by rewriting the leading quantity and
 *    leaving every other word as typed;
 *  - combining a week's shopping list, so "2 onions" and "1 onion" read as
 *    "3 onions";
 *  - matching lines to aisles and pantry staples, by a food key that ignores
 *    quantity, case, plurals and preparation words.
 *
 * It is a heuristic, and is wrong sometimes. Every use of it is built so a
 * wrong reading costs little: scaling leaves a line it cannot read untouched,
 * and the combined list keeps lines it cannot add up as separate parts.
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
  /** Written with decimals ("1.5 kg") rather than fractions ("1½ cups"). */
  metric?: boolean;
}

/**
 * Canonical units. Pints and quarts are left out of the volume conversions on
 * purpose: a British pint is 568 ml and an American one 473, and adding one to
 * millilitres would be wrong for half the people reading the recipe. They are
 * still units, so two pints of milk still add up to two pints.
 */
const UNITS: Record<string, UnitDef> = {
  g: { label: "g", plural: "g", dimension: "mass", toBase: 1, metric: true },
  kg: { label: "kg", plural: "kg", dimension: "mass", toBase: 1000, metric: true },
  mg: { label: "mg", plural: "mg", dimension: "mass", toBase: 0.001, metric: true },
  oz: { label: "oz", plural: "oz", dimension: "mass", toBase: 28.3495 },
  lb: { label: "lb", plural: "lb", dimension: "mass", toBase: 453.592 },
  ml: { label: "ml", plural: "ml", dimension: "volume", toBase: 1, metric: true },
  cl: { label: "cl", plural: "cl", dimension: "volume", toBase: 10, metric: true },
  dl: { label: "dl", plural: "dl", dimension: "volume", toBase: 100, metric: true },
  l: { label: "l", plural: "l", dimension: "volume", toBase: 1000, metric: true },
  tsp: { label: "tsp", plural: "tsp", dimension: "volume", toBase: 5 },
  tbsp: { label: "tbsp", plural: "tbsp", dimension: "volume", toBase: 15 },
  cup: { label: "cup", plural: "cups", dimension: "volume", toBase: 240 },
  "fl oz": { label: "fl oz", plural: "fl oz", dimension: "volume", toBase: 29.5735 },
  pint: { label: "pint", plural: "pints", dimension: "count" },
  quart: { label: "quart", plural: "quarts", dimension: "count" },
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
  stick: { label: "stick", plural: "sticks", dimension: "count" },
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
const UNIT_PATTERN = Object.keys(UNIT_ALIASES)
  // Single letters are matched separately (CASE_SENSITIVE_UNITS), except g
  // and l, which mean only one thing whatever their case.
  .filter((a) => a.length > 1 || a === "g" || a === "l")
  .sort((a, b) => b.length - a.length)
  .map((a) => a.replace(/[.]/g, "\\.").replace(/ /g, "\\s*"))
  .join("|");

// "1 1/2" has to be tried before "1", or the "1" would match on its own.
const NUMBER_ORDERED = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[${FRACTION_CHARS}])?|[${FRACTION_CHARS}])`;

const LEADING_QUANTITY = new RegExp(
  // optional "2 x " multiplier
  `^\\s*(?:(\\d+)\\s*[x×]\\s*)?` +
    // the quantity, possibly a range
    `(${NUMBER_ORDERED})(?:\\s*(?:-|–|—|to)\\s*(${NUMBER_ORDERED}))?` +
    // a unit, glued on ("250g") or after a space, then a word boundary
    `(?:\\s*(${UNIT_PATTERN}|[tTcC])(?![\\p{L}]))?`,
  "iu"
);

/** "1 1/2", "1½", "1,5", "3/4", "½" → a number. */
export function parseNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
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
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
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
  /** Where the quantity (and unit) ends in `text`, for rewriting it. 0 when there is none. */
  quantityEnd: number;
  /** The "2 x" multiplier, when the line had one. */
  multiplier: number | null;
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
  const m = s.match(new RegExp(`^(${UNIT_PATTERN})(?![\\p{L}])`, "iu"));
  if (!m) return null;
  const unit =
    UNIT_ALIASES[m[1].toLowerCase().replace(/\s+/g, " ")] ??
    UNIT_ALIASES[m[1].toLowerCase().replace(/\s+/g, "")];
  return unit ? { unit, length: m[0].length } : null;
}

/** Containers a pack size is written before: "2 x 400g tins tomatoes". */
const CONTAINER_UNITS = new Set(["can", "tin", "jar", "pack", "packet", "bag", "bottle"]);

/** Reads one ingredient line. Never throws; a line it cannot read has quantity null. */
export function parseIngredient(text: string): ParsedIngredient {
  let line = text.replace(/\s+/g, " ").trim();
  // "a pinch of salt", "an 800g bag of rice": "a" is one, but only before a
  // unit. "a little oil" and "a few leaves" stay without an amount.
  const article = line.match(/^(an?)\s+/i);
  if (article && leadingUnit(line.slice(article[0].length))) {
    // Padded to the article's length, so positions in this line are still
    // positions in the text the caller has (scaleIngredientLine relies on it).
    line = "1".padEnd(article[1].length, " ") + line.slice(article[1].length);
  }
  // "Pinch of salt", "Handful of basil": a unit with no number is one of it.
  // Read that way for combining, but marked so scaling leaves the line alone
  // (quantityEnd stays 0 below) — a pinch doubled is still a pinch.
  let impliedOne = false;
  const bare = article ? null : leadingUnit(line);
  if (bare && /^\s+of\s/i.test(line.slice(bare.length))) {
    line = "1 " + line;
    impliedOne = true;
  }
  const match = line.match(LEADING_QUANTITY);

  let quantity: number | null = null;
  let quantityMax: number | null = null;
  let unit: string | null = null;
  let multiplier: number | null = null;
  let quantityEnd = 0;

  if (match && match[2]) {
    const q = parseNumber(match[2]);
    if (q !== null) {
      multiplier = match[1] ? Number(match[1]) : null;
      const times = multiplier ?? 1;
      quantity = q * times;
      const max = match[3] ? parseNumber(match[3]) : null;
      quantityMax = max !== null ? max * times : null;
      const rawUnit = match[4];
      if (rawUnit) {
        unit =
          rawUnit.length === 1
            ? CASE_SENSITIVE_UNITS[rawUnit] ?? UNIT_ALIASES[rawUnit.toLowerCase()] ?? null
            : UNIT_ALIASES[rawUnit.toLowerCase().replace(/\s+/g, " ")] ??
              UNIT_ALIASES[rawUnit.toLowerCase().replace(/\s+/g, "")] ??
              null;
      }
      quantityEnd = match[0].length;
    }
  }

  let rest = line.slice(quantityEnd).trim();
  let preparation: string | null = null;

  // "1 (14 oz) can coconut milk": a pack size in brackets, then the unit.
  if (quantity !== null && !unit) {
    const sized = rest.match(/^\(([^)]*)\)\s*/);
    if (sized) {
      const after = leadingUnit(rest.slice(sized[0].length));
      if (after) {
        unit = after.unit;
        preparation = sized[1].trim() || null;
        rest = rest.slice(sized[0].length + after.length).trim();
      }
    }
  }
  // "2 x 400g tins chopped tomatoes": the amount is 800 g; "tins" is how it
  // comes, not what it is, and would otherwise keep it from matching "tomatoes".
  if (unit && UNITS[unit]?.toBase !== undefined) {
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
    preparation = rest.slice(comma + 1).trim() || null;
    food = rest.slice(0, comma).trim();
  }
  if (paren && food.includes(paren[0])) {
    food = food.replace(paren[0], "").replace(/\s+/g, " ").trim();
    preparation = [paren[1].trim(), preparation].filter(Boolean).join(", ") || null;
  }
  if (!food) food = rest || line;
  if (impliedOne) quantityEnd = 0;

  return {
    text,
    quantity,
    quantityMax,
    unit,
    food,
    preparation,
    foodKey: foodKey(food) || foodKey(line),
    quantityEnd,
    multiplier,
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
  const metric = unit ? Boolean(UNITS[unit]?.metric) : false;
  if (metric) {
    if (value >= 100) return String(Math.round(value / 5) * 5);
    if (value >= 10) return String(Math.round(value));
    return String(Math.round(value * 10) / 10);
  }
  if (value >= 10) return String(Math.round(value));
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

/** "cup" or "cups", as the amount needs. Metric units never change. */
export function unitLabel(unit: string, quantity: number): string {
  const def = UNITS[unit];
  if (!def) return unit;
  return quantity > 1 ? def.plural : def.label;
}

/**
 * The line with its quantity multiplied by `factor` and everything else as
 * typed. "1 1/2 cups flour, sifted" × 2 → "3 cups flour, sifted".
 *
 * Only the leading quantity is touched. A number later in the line is often
 * not an amount ("bake at 200C", "a 400g tin" after "1"), and rewriting it
 * would be wrong more often than right. A "2 x 400g tins" line scales the 2.
 * A line with no quantity ("Salt, to taste") comes back unchanged.
 */
export function scaleIngredientLine(text: string, factor: number): string {
  if (factor === 1 || !Number.isFinite(factor) || factor <= 0) return text;
  const parsed = parseIngredient(text);
  if (parsed.quantity === null || parsed.quantityEnd === 0) return text;

  const leading = text.match(/^\s*/)?.[0] ?? "";
  const after = text.replace(/\s+/g, " ").trim().slice(parsed.quantityEnd);

  if (parsed.multiplier !== null) {
    // Keep the pack size, scale how many packs: "2 x 400g" → "3 x 400g".
    const packs = parsed.multiplier * factor;
    const original = text.replace(/\s+/g, " ").trim();
    const rewritten = original.replace(/^(\d+)(\s*[x×])/i, `${formatQuantity(packs)}$2`);
    return leading + rewritten;
  }

  const unitText = parsed.unit ? unitLabel(parsed.unit, parsed.quantity * factor) : "";
  // Keep whatever the original wrote for the unit when it was glued on or
  // spelt out, so "250g" stays "500g" and "2 tablespoons" stays "4 tablespoons".
  const original = text.replace(/\s+/g, " ").trim().slice(0, parsed.quantityEnd);
  const unitMatch = original.match(new RegExp(`(\\s*)(${UNIT_PATTERN}|[tTcC])$`, "iu"));
  const amount =
    parsed.quantityMax !== null
      ? `${formatQuantity(parsed.quantity * factor, parsed.unit)}–${formatQuantity(parsed.quantityMax * factor, parsed.unit)}`
      : formatQuantity(parsed.quantity * factor, parsed.unit);
  let unitPart = "";
  if (parsed.unit && unitMatch) {
    const written = unitMatch[2];
    const spelledOut = written.length > 4 && written.toLowerCase() !== parsed.unit;
    unitPart = unitMatch[1] + (spelledOut ? respellUnit(written, parsed.quantity * factor) : written.length === 1 ? written : unitText);
  }
  // A plain count changes its noun with the number: "2 eggs" × ½ is "1 egg",
  // "1 large onion, chopped" × 2 is "2 large onions, chopped".
  const top = parsed.quantityMax ?? parsed.quantity;
  const rest = parsed.unit ? after : renumberNoun(after, top, top * factor);
  return leading + amount + unitPart + rest;
}

/**
 * Makes the food in a count line agree with its new number. Only the last word
 * before any comma or bracket is touched, and only in the plain cases
 * (-s, -es, -ies); anything else is left as written.
 */
function renumberNoun(after: string, before: number, now: number): string {
  const wasPlural = before > 1;
  const isPlural = now > 1;
  if (wasPlural === isPlural) return after;
  const cut = after.search(/[,(]/);
  const head = cut === -1 ? after : after.slice(0, cut);
  const tail = cut === -1 ? "" : after.slice(cut);
  const m = head.match(/^(.*?)([\p{L}]+)(\s*)$/u);
  if (!m) return after;
  const [, start, word, space] = m;
  let next = word;
  if (isPlural) {
    if (/[^aeiou]y$/i.test(word)) next = word.slice(0, -1) + "ies";
    else if (/(s|x|z|ch|sh)$/i.test(word) || /^(tomato|potato)$/i.test(word)) next = word + "es";
    else next = word + "s";
  } else {
    const single = singularize(word);
    // singularize lower-cases; keep the original's capital if it had one.
    next = word[0] === word[0].toUpperCase() ? single[0].toUpperCase() + single.slice(1) : single;
  }
  return start + next + space + tail;
}

/** "tablespoon" ↔ "tablespoons", keeping how the recipe spelt it. */
function respellUnit(written: string, quantity: number): string {
  const lower = written.toLowerCase();
  const plural = quantity > 1;
  if (plural && !/s$/.test(lower)) return written + (/(ch|sh)$/.test(lower) ? "es" : "s");
  if (!plural && /s$/.test(lower) && !/(ss)$/.test(lower)) {
    return /(ches|shes)$/.test(lower) ? written.slice(0, -2) : written.slice(0, -1);
  }
  return written;
}

/** One ingredient line on its way into a combined list, with whatever the caller wants carried along. */
export interface MergeInput<T> {
  text: string;
  ref: T;
}

export interface CombinedPart {
  quantity: number;
  unit: string | null;
}

export interface CombinedIngredient<T> {
  foodKey: string;
  /** "3 onions", "550 g + 2 tbsp butter", "Salt". What to show. */
  label: string;
  /** The food as the first line wrote it. */
  food: string;
  /** The amounts that could be added up, one per incompatible unit. */
  parts: CombinedPart[];
  /** True when at least one line had no amount ("Salt"), so "+ some" is implied. */
  hasUnquantified: boolean;
  /** Every line that went into this, in the order given. */
  lines: { text: string; ref: T; parsed: ParsedIngredient }[];
}

/**
 * Adds up a list of ingredient lines by food. Lines whose amounts share a
 * dimension (grams and kilos, teaspoons and cups) are converted and summed;
 * different dimensions stay as separate parts of the same item ("500 g + 1
 * cup flour") rather than being forced together with a guessed density.
 *
 * Order is the order each food first appears, so a list still reads roughly
 * in the order of the week.
 */
export function combineIngredients<T>(inputs: MergeInput<T>[]): CombinedIngredient<T>[] {
  const byKey = new Map<string, CombinedIngredient<T>>();
  // Per item, per dimension (or per non-convertible unit): running total and
  // the units it was written in, to pick a display unit at the end.
  const totals = new Map<string, Map<string, { base: number; units: Set<string>; dim: UnitDimension }>>();

  for (const input of inputs) {
    const parsed = parseIngredient(input.text);
    const key = parsed.foodKey || input.text.toLowerCase().trim();
    let item = byKey.get(key);
    if (!item) {
      item = { foodKey: key, label: "", food: parsed.food, parts: [], hasUnquantified: false, lines: [] };
      byKey.set(key, item);
      totals.set(key, new Map());
    }
    item.lines.push({ text: input.text, ref: input.ref, parsed });

    if (parsed.quantity === null) {
      item.hasUnquantified = true;
      continue;
    }
    const def = parsed.unit ? UNITS[parsed.unit] : undefined;
    const convertible = def && def.toBase !== undefined;
    const bucketKey = convertible ? def.dimension : `unit:${parsed.unit ?? ""}`;
    const bucket = totals.get(key)!;
    const entry = bucket.get(bucketKey) ?? {
      base: 0,
      units: new Set<string>(),
      dim: def?.dimension ?? "count",
    };
    // A range is bought at its top: "2–3 carrots" goes on the list as 3.
    const amount = parsed.quantityMax ?? parsed.quantity;
    entry.base += convertible ? amount * def.toBase! : amount;
    if (parsed.unit) entry.units.add(parsed.unit);
    bucket.set(bucketKey, entry);
  }

  for (const [key, item] of byKey) {
    const bucket = totals.get(key)!;
    for (const [bucketKey, entry] of bucket) {
      if (bucketKey.startsWith("unit:")) {
        const unit = bucketKey.slice(5) || null;
        item.parts.push({ quantity: entry.base, unit });
      } else {
        const unit = pickDisplayUnit(entry.units, entry.base);
        item.parts.push({ quantity: entry.base / UNITS[unit].toBase!, unit });
      }
    }
    // The name to show: the plainest way any line wrote it ("onion" over
    // "large onion"), preferring lines that had an amount, since "Sugar" on
    // its own line is usually a capitalised afterthought. Then made to agree
    // with the total: three single lemons are "3 lemons".
    const quantified = item.lines.filter((l) => l.parsed.quantity !== null);
    const pool = quantified.length > 0 ? quantified : item.lines;
    const base = pool.reduce((best, l) =>
      l.parsed.food.split(/\s+/).length < best.parsed.food.split(/\s+/).length ? l : best
    );
    let food = base.parsed.food;
    const countPart = item.parts.find((p) => p.unit === null);
    if (countPart && base.parsed.unit === null && base.parsed.quantity !== null) {
      food = renumberNoun(food, base.parsed.quantityMax ?? base.parsed.quantity, countPart.quantity);
    }
    item.food = food;
    item.label = labelFor(item.parts, food, item.hasUnquantified);
  }

  return [...byKey.values()];
}

/**
 * The unit a sum is shown in: the one it was written in when there was only
 * one; otherwise the largest unit used that still gives at least 1 — so
 * 500 g + 1 kg is "1.5 kg", and 1 tbsp + 1 tsp is "1⅓ tbsp".
 */
function pickDisplayUnit(units: Set<string>, base: number): string {
  const list = [...units];
  // 2800 g reads better as 2.8 kg, and 1000 ml as 1 l.
  if (base >= 1000 && list.every((u) => u === "g" || u === "kg")) return "kg";
  if (base >= 1000 && list.every((u) => u === "ml" || u === "l" || u === "cl" || u === "dl")) return "l";
  if (list.length === 1) return list[0];
  const sorted = list.sort((a, b) => UNITS[b].toBase! - UNITS[a].toBase!);
  return sorted.find((u) => base / UNITS[u].toBase! >= 1) ?? sorted[sorted.length - 1];
}

function labelFor(parts: CombinedPart[], food: string, hasUnquantified: boolean): string {
  if (parts.length === 0) return food;
  const amounts = parts.map((p) =>
    p.unit ? `${formatQuantity(p.quantity, p.unit)} ${unitLabel(p.unit, p.quantity)}` : formatQuantity(p.quantity)
  );
  return `${amounts.join(" + ")} ${food}${hasUnquantified ? ", and more" : ""}`.trim();
}
