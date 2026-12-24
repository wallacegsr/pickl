import {
  endOf,
  findAmounts,
  formatQuantity,
  isPlural,
  NUMBER,
  parseIngredient,
  parseNumber,
  singularize,
  tidyLine,
  TO,
  unitLabel,
  UNIT_PATTERN,
  type Piece,
  type SecondMeasure,
} from "@/lib/ingredientParse";
import {
  bestFigure,
  degreesApart,
  inBaseUnits,
  isIn,
  needsConverting,
  staysInCups,
  toCelsius,
  toCentimetres,
  toFahrenheit,
  toInches,
  writeAmount,
  type Food,
  type Joined,
  type Target,
} from "@/lib/measures";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * A recipe's text as someone wants to cook from it: its amounts multiplied for
 * the number they are cooking for, and in the units they cook in (measures.ts).
 * Every other word stays as the recipe has it.
 *
 * Recipes are stored as they were written, and this is only done on the way to
 * the screen. What can't be read, or has no close measure, is left alone.
 */

interface Edit {
  start: number;
  end: number;
  text: string;
}

/** `text` with each edit made, and "an 8-inch tin" turned into "a 20 cm tin". */
function applyEdits(text: string, edits: Edit[]): string {
  let out = "";
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    if (edit.start < at) continue;
    out += text.slice(at, edit.start);
    if (/^[\d]/.test(edit.text)) {
      const an = /^(?:8|11(?!\d)|18(?!\d))/.test(edit.text);
      out = out.replace(/\b(a)n?(\s+)$/i, an ? "$1n$2" : "$1$2");
    }
    out += edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}

/** "x " after a number, so "1 14-oz can" becomes "1 x 400 g can" and not 1,400 g. */
const times = (text: string, at: number) => (/\p{N}\s$/u.test(text.slice(0, at)) ? "x " : "");

/* ---------------------------------------------------------------- amounts */

/** Where the name of a food ends in a sentence. */
const FOOD_ENDS =
  /[^\p{L}\s'’&-]|(?:^|\s)(?:with|to|in|into|over|on|onto|until|then|at|for|of|plus|from|while|if|as|per|by|through|between|around|after|before|such|so|when|but|using|and(?!\s+half\b)|or(?=\s+(?:more|less|so|as|to)\b))(?=\s|$)/iu;

/** The food an amount is of, from the words after it: "flour", from " of the flour and stir". */
function foodAt(text: string): string {
  const words = text.replace(
    /^[\s-]*(?:\([^)]*\)\s*)?(?:of\s+)?(?:(?:the|your|remaining|reserved|\d+\s*%)\s+)*/i,
    ""
  );
  const end = words.search(FOOD_ENDS);
  return (end === -1 ? words : words.slice(0, end)).trim();
}

/** "an 8-ounce ramekin" holds fluid ounces. */
const VESSEL = /^[\s-]*(?:ramekin|glass|mug|custard cup|(?:airtight|mason|canning) jar)/i;
/** What a pack of something comes in; its size is in fluid ounces, not cups. */
const CONTAINER = /^[\s-]*(?:can|tin|jar|bottle|carton|tub|pot|pack|packet|package|container|box)s?\b/i;

const DISH = /^\s*(?:[\p{L}-]+\s+){0,2}(?:dish|pan|saucepan|casserole|bowl|jug|pitcher|cooker|pot|oven)s?\b/iu;

/** One amount as it is written, multiplied: "2 tablespoons" × 2 is "4 tablespoons", and "250g" stays glued. */
function scaled(written: string, piece: Piece, factor: number): string {
  if (factor === 1) return written;
  const top = (piece.max ?? piece.quantity) * factor;
  const low = formatQuantity(piece.quantity * factor, piece.unit);
  const amount = piece.max === null ? low : `${low}–${formatQuantity(top, piece.unit)}`;
  const m = piece.unit && written.match(new RegExp(`(\\s*-?\\s*)(${UNIT_PATTERN}|[tTcC])\\.?$`, "iu"));
  if (!m) return amount;
  const [, space, unit] = m;
  // "tablespoon" agrees with its number and stays spelt out; short forms are
  // written one way. "8-ounce" stays singular.
  if (space.includes("-") || unit.length === 1) return amount + space + unit;
  const speltOut = unit.length > 4 && unit.toLowerCase() !== piece.unit;
  return amount + space + (speltOut ? agree(unit, isPlural(top)) : unitLabel(piece.unit!, top));
}

/** A whole amount, multiplied: "2 lb 4 oz" × 2 is "4 lb 8 oz". */
function asWritten(text: string, pieces: Piece[], factor: number): string {
  return pieces
    .map((piece, i) => {
      const before = i === 0 ? "" : text.slice(pieces[i - 1].end, piece.start);
      return before + scaled(text.slice(piece.start, piece.end), piece, factor);
    })
    .join("");
}

/**
 * The edits that put one amount right: multiplied, in the units wanted, and
 * said once. "200 g / 7 oz flour" is "200 g flour" to someone cooking in
 * grams. As the recipe wrote it both are kept, and both are multiplied.
 */
function amountEdits(
  text: string,
  amount: Piece[],
  also: SecondMeasure[],
  { factor, units, food }: { factor: number; units: UnitSystem; food: Food }
): Edit[] {
  const put = (pieces: Piece[]): Edit => ({
    start: pieces[0].start,
    end: endOf(pieces),
    text: asWritten(text, pieces, factor),
  });
  const asItIs = () => [amount, ...also.flatMap((a) => a.amounts)].map(put);
  // Taking out ", (about 2 cups)" takes its comma, when another follows or nothing does.
  const drop = ({ start, end }: SecondMeasure): Edit => ({
    start: text[start - 1] === "," && /^(?:,|$)/.test(text.slice(end)) ? start - 1 : start,
    end,
    text: "",
  });
  if (units === "original") return asItIs();

  const after = text.slice(endOf(amount));
  const packed = CONTAINER.test(after);
  // "a 2-litre dish" is "an 8-cup dish".
  const describes = /\p{N}\s*-\s*\p{L}/u.test(text.slice(amount[0].start, endOf(amount))) || DISH.test(after);
  const inUnits = (pieces: Piece[]) => {
    const base = inBaseUnits(pieces, food, units);
    if (!base) return null;
    const { low, high } = base;
    const amountText = writeAmount({ ...base, low: low * factor, high: high && high * factor }, units, packed);
    if (!amountText) return null;
    const written = describes ? amountText.replace(/ (cup|quart)s?$/, "-$1") : amountText;
    return { written, beside: staysInCups(pieces, base, food, units) };
  };

  if (needsConverting(amount, units)) {
    const best = bestFigure(amount, also, food, units);
    const converted = best && (isIn(best, units) ? { written: asWritten(text, best, factor), beside: false } : inUnits(best));
    if (!best || !converted) return asItIs();
    const { start } = amount[0];
    const inBrackets = text.lastIndexOf("(", start) > text.lastIndexOf(")", start);
    const both = asWritten(text, best, factor) + (inBrackets ? ` / ${converted.written}` : ` (${converted.written})`);
    return [
      { start, end: endOf(amount), text: times(text, start) + (converted.beside ? both : converted.written) },
      ...also.map(drop),
    ];
  }

  // The amount is right as it is, or is in spoons. Whatever is beside it is
  // kept if it is right too; beside spoons it is worth converting, as in
  // "8 tbsp (4 oz) butter", unless that only says the spoons again.
  const spoons = !isIn(amount, units);
  return [
    put(amount),
    ...also.flatMap((second) => {
      const { amounts, start, end } = second;
      if (!amounts.some((pieces) => needsConverting(pieces, units))) return amounts.map(put);
      const own = amounts.find((pieces) => isIn(pieces, units));
      const converted = spoons ? inUnits(amounts[0])?.written : undefined;
      const beside = own ? asWritten(text, own, factor) : converted && !/sp$/.test(converted) ? converted : null;
      return beside ? [{ start, end, text: ` (${beside})` }] : [drop(second)];
    }),
  ];
}

/** Every amount in running text, in the units wanted. */
function amountsIn(text: string, units: Target, from: number): Edit[] {
  const found = findAmounts(text, from);
  return found.flatMap(({ amount, also }, i) => {
    if (!needsConverting(amount, units)) return [];
    const after = text.slice(endOf(amount));
    const food = foodAt(text.slice(also.length > 0 ? also[also.length - 1].end : endOf(amount)));
    // "a 12-cup muffin tin" and "divide between 4 cups" count cups rather than measure with them.
    const shared = !food && /\b(?:into|between|among) $/i.test(text.slice(0, amount[0].start));
    if (amount[0].unit === "cup" && (shared || /^[\s-]*(?:muffin|cupcake|popover)/i.test(after))) return [];
    // Said in the right units just before, in a way that didn't read as the same amount: leave both.
    const previous = found[i - 1];
    if (previous && /^[\s/(),]*(?:or\s+)?$/i.test(text.slice(endOf(previous.amount), amount[0].start)) && isIn(previous.amount, units)) {
      return [];
    }
    const holds = amount[0].unit === "oz" && VESSEL.test(after);
    const read = holds ? amount.map((piece) => ({ ...piece, unit: "fl oz" })) : amount;
    return amountEdits(text, read, also, { factor: 1, units, food: { name: food, line: text } });
  });
}

/* ------------------------------------------------------------ temperatures */

const DEGREE = "(?:[°º˚]|-?\\s*deg(?:\\.|(?:rees?)?\\b))";
const TEMPERATURE = new RegExp(
  `(\\d{1,3})(?:\\s*${DEGREE}?\\s*(?:[FC]\\b)?${TO}(\\d{1,3}))?` +
    `(?:\\s*(${DEGREE})(?:\\s*(F|C|fahrenheit|celsius|centigrade)\\b)?|\\s?(F|C)\\b)`,
  "giu"
);
/** What can stand between two ways of giving one oven temperature: "180C/160C fan/350F". */
const OVEN_BETWEEN =
  "(?:[\\s/(),;|]|or\\b|about\\b|fan\\b|oven\\b|convection\\b|conventional\\b|electric\\b|gas(?:\\s*mark)?\\s*\\d+|\\d{2,3}\\s*[°º˚]?\\s*[FC]\\b)*";
const givenIn = (letter: string) => {
  const measure = `\\d{2,3}\\s*${DEGREE}?\\s*${letter}\\b`;
  return {
    after: new RegExp(`^${OVEN_BETWEEN}${measure}`, "iu"),
    before: new RegExp(`${measure}${OVEN_BETWEEN}$`, "iu"),
  };
};
const GIVEN_DEGREES = { metric: givenIn("C"), imperial: givenIn("F") };

function givenBeside(text: string, start: number, end: number, given: { before: RegExp; after: RegExp }): boolean {
  return given.after.test(text.slice(end, end + 60)) || given.before.test(text.slice(Math.max(0, start - 60), start));
}

function temperaturesIn(text: string, units: Target): Edit[] {
  return [...text.matchAll(TEMPERATURE)].flatMap((m): Edit[] => {
    const [all, low, high, degree, after, alone] = m;
    const end = m.index + all.length;
    const below = /(?:^|[\s(])[-−]$/.test(text.slice(0, m.index));
    const start = below ? m.index - 1 : m.index;
    const values = [low, high].filter(Boolean).map((n) => (below ? -n : Number(n)));
    const letter = (after ?? alone)?.[0].toUpperCase();
    if (/[\p{L}\p{N}]/u.test(text[start - 1] ?? "")) return [];
    // "2 c flour" is cups; and "350°" alone is an oven in Fahrenheit, since no kitchen's goes to 350°C.
    if (!degree && Math.abs(values[0]) < 50) return [];
    if (!letter && !(units === "metric" && values.every((v) => v >= 300 && v % 25 === 0))) return [];
    if (letter === (units === "metric" ? "C" : "F")) return [];
    if (givenBeside(text, start, end, GIVEN_DEGREES[units])) return [];
    const apart =
      /\b(?:by|within)\s+(?:about\s+)?$/i.test(text.slice(0, start)) ||
      /^\s*(?:lower|higher|less|more|cooler|hotter|below|above|difference)\b/i.test(text.slice(end));
    const converted = values.map((v) => (apart ? degreesApart(v, units) : units === "metric" ? toCelsius(v) : toFahrenheit(v)));
    const range = converted.filter((v, i) => v !== converted[i - 1]).join("–");
    return [{ start, end, text: `${range}°${units === "metric" ? "C" : "F"}` }];
  });
}

/* ----------------------------------------------------------------- lengths */

const BY = "\\s*(?:-\\s*)?(?:x|×|by)\\s*(?:-\\s*)?";
/** One size, a range, or two or three multiplied, each number with its own unit or only the last. */
const sizes = (unit: string) => `(${NUMBER}(?:${unit})?(?:${BY}${NUMBER}(?:${unit})?){0,2}|${NUMBER}(?:${unit})?${TO}${NUMBER})`;
const INCH = "(?:[\\s-]*inch(?:es)?\\b|\\s?[″”\"]|-?in\\b|\\sin(?=\\.))";
const CENTIMETRE = "\\s*-?\\s*(?:cm|mm|centimet(?:re|er)s?|millimet(?:re|er)s?)\\b";
/** The hyphen of "9-inch-round tin" goes with the inches. */
const SIZE_IN = {
  metric: new RegExp(`${sizes(INCH)}(${INCH})(-(?=\\p{L}))?`, "giu"),
  imperial: new RegExp(`${sizes(CENTIMETRE)}(${CENTIMETRE})(-(?=\\p{L}))?`, "giu"),
};
const SIZE_BETWEEN = "[\\s/(),;|]*(?:(?:or|about)\\s+)?";
const givenAs = (unit: string) => ({
  after: new RegExp(`^${SIZE_BETWEEN}${sizes(unit)}${unit}`, "iu"),
  before: new RegExp(`${sizes(unit)}${unit}${SIZE_BETWEEN}$`, "iu"),
});
const GIVEN_SIZE = { metric: givenAs(CENTIMETRE), imperial: givenAs(INCH) };
const PAN = "(?:pan|dish|tin|tray|sheet|casserole|skillet|round|square)(?:e?s)?\\b";
/** "a 9x13 baking dish": American, and in inches, though it doesn't say. */
const BARE_PAN = new RegExp(
  `(\\d{1,2}(?:\\.5)?${BY}\\d{1,2}(?:\\.5)?(?:${BY}\\d{1,2})?)(?!${INCH}|${CENTIMETRE})(?=[\\s-]+(?:[\\p{L}-]+\\s+){0,3}${PAN})`,
  "giu"
);
const LARGEST_AMERICAN_PAN = 18;
/** "2 x 20cm round tins" is two tins, not one of 2 by 20. */
const PANS = new RegExp(`^[\\s-]*(?:[\\p{L}-]+\\s+){0,3}(?:${PAN}|cakes?\\b|tortillas?\\b)`, "iu");

/** The numbers of a size, in inches or centimetres, and how they are joined. */
function readSizes(written: string): { values: number[]; joined: Joined } {
  const found = [...written.matchAll(new RegExp(`(${NUMBER})\\s*-?\\s*(mm|millim)?`, "giu"))];
  const lastInMm = Boolean(found[found.length - 1]?.[2]);
  const values = found.map(([, number, mm]) => {
    const unitless = !new RegExp(`${NUMBER}\\s*-?\\s*(?:cm|centim)`, "iu").test(written);
    return (parseNumber(number) ?? 0) / (mm || (lastInMm && unitless) ? 10 : 1);
  });
  return { values, joined: /x|×|by/i.test(written) ? "by" : "to" };
}

function lengthsIn(text: string, units: Target): Edit[] {
  const marked = [...text.matchAll(SIZE_IN[units])];
  const bare = units === "metric" ? [...text.matchAll(BARE_PAN)] : [];
  const edits: Edit[] = [];
  for (const m of [...marked, ...bare]) {
    let start = m.index;
    let written = m[0];
    const [, , unit, hyphen] = m;
    let end = start + written.length;
    if (/[\p{L}\p{N}.,/⁄]/u.test(text[start - 1] ?? "")) continue;
    if (edits.some((edit) => start < edit.end && end > edit.start)) continue;
    // A closing quotation mark looks like the mark for inches.
    if (unit && /["”]/.test(unit) && /(?:^|[\s(])["“](?=\S)/.test(text.slice(0, start))) continue;
    if (unit && /^\sin$/i.test(unit)) {
      // "a 9 in. tin", but not "leave the 9 in. Then".
      if (!/^\.\s+\p{Ll}/u.test(text.slice(end))) continue;
      end += 1;
    }
    if (givenBeside(text, start, end, GIVEN_SIZE[units])) continue;
    const count = written.match(/^[1-3]\s*[x×]\s*(?=\d)/i);
    if (count && PANS.test(text.slice(end))) {
      const { values } = readSizes(written);
      if (values.length === 2 && values[1] >= 6) {
        start += count[0].length;
        written = written.slice(count[0].length);
      }
    }
    const { values, joined } = readSizes(written);
    if (values.length === 0 || values.some((v) => v <= 0 || (!unit && v > LARGEST_AMERICAN_PAN))) continue;
    const next = text.slice(end);
    let size: string;
    if (units === "metric") {
      size = toCentimetres(values, joined);
    } else {
      // "an 8-inch tin", but "8 inches across".
      const inches = toInches(values, joined);
      const describes =
        Boolean(hyphen) ||
        /^\s+(?!(?:thick|wide|long|deep|high|tall|apart|in|from|of|across|diameter|and|or|by|on|at|to|below|above|between|all|then|so|with|for)\b)\p{L}/iu.test(next);
      size = `${inches.text}${describes ? "-inch" : inches.plural ? " inches" : " inch"}`;
    }
    edits.push({ start, end, text: times(text, start) + size + (hyphen ? " " : "") });
  }
  return edits;
}

/* ------------------------------------------------------------------ whole */

function editsIn(text: string, units: Target, from: number): Edit[] {
  return [...temperaturesIn(text, units), ...lengthsIn(text, units), ...amountsIn(text, units, from)].filter(
    (edit) => edit.start >= from
  );
}

/** Any of a recipe's running text, a step of the method say, in the units wanted. */
export function convertText(text: string, units: UnitSystem): string {
  return units === "original" || !/\p{N}/u.test(text) ? text : applyEdits(text, editsIn(text, units, 0));
}

/**
 * An ingredient line, multiplied by `factor` and in the units wanted:
 * "1 1/2 cups flour, sifted" × 2 is "3 cups flour, sifted", or "360 g flour,
 * sifted".
 *
 * Only the leading amount is multiplied. A number later in the line is often
 * not an amount of the food ("bake at 200C", "about 150g each"), and changing
 * it would be wrong more often than right. "2 x 400g tins" multiplies the 2.
 * A line with no amount ("Salt, to taste") comes back unchanged.
 */
export function ingredientLine(
  text: string,
  { factor = 1, units = "original" }: { factor?: number; units?: UnitSystem }
): string {
  const by = Number.isFinite(factor) && factor > 0 ? factor : 1;
  if (by === 1 && units === "original") return text;
  const line = tidyLine(text);
  const { amount, also, multiplier, unitAt, food } = parseIngredient(line);
  // "1-inch piece of ginger": the number is a length, so there is no amount to go by.
  if (units !== "original" && amount[0]?.unit === null && lengthsIn(line, units).some((edit) => edit.start === amount[0].start)) {
    return convertText(ingredientLine(line, { factor: by }), units);
  }

  const edits: Edit[] = [];
  if (amount.length > 0) {
    const packs = multiplier !== null;
    const name = foodAt(food);
    edits.push(...amountEdits(line, amount, also, { factor: packs ? 1 : by, units, food: { name, line } }));
    if (packs) edits.push({ start: 0, end: String(multiplier).length, text: formatQuantity(multiplier * by) });
    const top = amount[0].max ?? amount[0].quantity;
    if (unitAt) {
      // "1 (14 oz) can" × 2 is "2 (14 oz) cans".
      edits.push({ ...unitAt, text: agree(line.slice(unitAt.start, unitAt.end), isPlural(top * by)) });
    } else if (amount[0].unit === null) {
      edits.push(...agreeingNoun(line, endOf(amount), isPlural(top), isPlural(top * by)));
    }
  }
  if (units !== "original") {
    const beside = (edit: Edit) => also.some((a) => edit.start < a.end && edit.end > a.start);
    const from = amount.length > 0 ? endOf(amount) : 0;
    edits.push(...editsIn(line, units, from).filter((edit) => !beside(edit)));
  }

  const next = applyEdits(line, edits);
  return next === line ? text : (text.match(/^\s*/)?.[0] ?? "") + next;
}

/**
 * ingredientLine for one reader's units, remembering each line: a shopping
 * list is drawn again at every tick.
 */
export function lineReader(units: UnitSystem): (text: string) => string {
  const read = new Map<string, string>();
  return (text) => {
    const line = read.get(text) ?? ingredientLine(text, { units });
    read.set(text, line);
    return line;
  };
}

/** What is counted, when that isn't the last word: "1 large head of lettuce", "1 (2-inch) piece ginger". */
const COUNTED = new RegExp(
  `^(\\s*(?:\\([^)]*\\)\\s*)?(?:[\\p{L}\\p{N}-]+\\s+)?)(${UNIT_PATTERN}|pieces?|packages?|containers?|blocks?|box(?:es)?|balls?|ribs?|recipes?|batch(?:es)?)(?![\\p{L}-])`,
  "iu"
);

/**
 * Makes the food in a count agree with its new number: "2 eggs" halved is
 * "1 egg", and "1 large onion, chopped" doubled "2 large onions, chopped".
 * Nothing after a comma or bracket is touched.
 */
function agreeingNoun(line: string, from: number, wasPlural: boolean, nowPlural: boolean): Edit[] {
  const after = line.slice(from);
  if (wasPlural === nowPlural || after.startsWith("-")) return [];
  const m = after.match(COUNTED) ?? after.match(/^([^,(]*?)(\p{L}+)\s*(?=[,(]|$)/u);
  if (!m) return [];
  const start = from + m[1].length;
  return [{ start, end: start + m[2].length, text: agree(m[2], nowPlural) }];
}

/** The same for a food on its own: "large onion", now that there are three of them. */
export function agreeFood(food: string, before: number, now: number): string {
  return applyEdits(food, agreeingNoun(food, 0, isPlural(before), isPlural(now)));
}

/** "tablespoon" and "tablespoons", in the plain cases (-s, -es, -ies, -ves); anything else as written. */
function agree(word: string, plural: boolean): string {
  const single = singularize(word);
  if (!plural) return word[0] === word[0].toUpperCase() ? single[0].toUpperCase() + single.slice(1) : single;
  if (single !== word.toLowerCase()) return word;
  if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + "ies";
  if (/(?:lea|loa|hal)f$/i.test(word)) return word.slice(0, -1) + "ves";
  if (/(s|x|z|ch|sh)$/i.test(word) || /^(tomato|potato)$/i.test(word)) return word + "es";
  return word + "s";
}
