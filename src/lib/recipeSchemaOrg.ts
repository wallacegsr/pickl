import { parseDurationMinutes, parseServings, type RecipeDraft } from "@/lib/recipeText";
import { tagKey } from "@/lib/tagNames";

/**
 * Reads a recipe out of a web page's structured data.
 *
 * Almost every recipe site publishes its recipe as schema.org `Recipe` in a
 * `<script type="application/ld+json">` block, because that is what search
 * engines read for recipe cards. That is the whole reason link import can work
 * without a scraper per site: the site has already said, in a standard shape,
 * which lines are ingredients and which are steps.
 *
 * The standard is loose and sites are looser, so this is mostly tolerance:
 *
 *   - the Recipe may be the top-level object, one item of an array, one node
 *     of an `@graph`, or a `mainEntity` of a WebPage;
 *   - `@type` may be a string or an array, and may be a full IRI;
 *   - instructions may be one string (with or without HTML), a list of
 *     strings, a list of HowToStep, or HowToSections of HowToSteps;
 *   - strings carry HTML tags and entities, sometimes encoded twice;
 *   - yields are "4", 4, "4 servings" or ["4", "4 servings"]; times are
 *     ISO-8601 durations ("PT1H30M") or, against the spec, "20 mins".
 *
 * When there is no JSON-LD Recipe, the older microdata form
 * (`itemprop="recipeIngredient"`) is tried — cheaply, with no DOM — and
 * otherwise the answer is null and the person is told to paste the recipe.
 *
 * Pure and dependency-free (no DOM parser: none ships with Node, and adding
 * one for this is not worth a dependency). Nothing here touches the network;
 * src/lib/recipeUrlImport.ts does that. The result is a DRAFT for the recipe
 * form, never saved directly, so a field read slightly wrong costs the person
 * one edit — which is why this prefers keeping text to dropping it.
 */

export interface UrlRecipeDraft extends RecipeDraft {
  /** Suggested tags, comma-separated the way the form's tag box takes them. */
  tags: string;
  /** Only when the page's category says something definite. */
  mealType?: string[];
}

export interface ExtractedRecipe {
  draft: UrlRecipeDraft;
  /** Candidate photo URLs, absolute, best first. */
  imageUrls: string[];
  via: "json-ld" | "microdata";
}

// Limits matching recipeSchema, so a long page can always be saved as drafted.
const MAX_NAME = 300;
const MAX_INGREDIENTS = 20_000;
const MAX_INSTRUCTIONS = 50_000;
const MAX_NOTES = 10_000;
const MAX_DESCRIPTION = 2_000;
const MAX_TAGS = 5;
/** Deep enough for any real page; a cap so a hostile one cannot recurse forever. */
const MAX_DEPTH = 12;

type Json = unknown;
type Node = Record<string, Json>;

// ---------------------------------------------------------------------------
// Text cleaning
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”",
  bdquo: "„", laquo: "«", raquo: "»", bull: "•", middot: "·", deg: "°", times: "×", divide: "÷",
  frac12: "½", frac14: "¼", frac34: "¾", frac13: "⅓", frac23: "⅔", frac15: "⅕", frac16: "⅙",
  frac18: "⅛", frac38: "⅜", frac58: "⅝", frac78: "⅞", prime: "′", Prime: "″", copy: "©",
  reg: "®", trade: "™", shy: "", zwj: "", zwnj: "", euro: "€", pound: "£", cent: "¢", micro: "µ",
  aacute: "á", agrave: "à", acirc: "â", auml: "ä", atilde: "ã", aring: "å", aelig: "æ",
  ccedil: "ç", eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", iacute: "í", igrave: "ì",
  icirc: "î", iuml: "ï", ntilde: "ñ", oacute: "ó", ograve: "ò", ocirc: "ô", ouml: "ö",
  otilde: "õ", oslash: "ø", uacute: "ú", ugrave: "ù", ucirc: "û", uuml: "ü", yacute: "ý",
  szlig: "ß", Aacute: "Á", Eacute: "É", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Ouml: "Ö",
  Uuml: "Ü", Auml: "Ä", oelig: "œ",
};

function decodeOnce(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const hex = entity[1] === "x" || entity[1] === "X";
      const cp = hex ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      const valid = cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
      return valid ? String.fromCodePoint(cp) : match;
    }
    return NAMED_ENTITIES[entity] ?? NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Entities decoded, twice if the first pass left more: plenty of sites
 * escape their JSON-LD's strings and then escape the result ("&amp;#39;").
 */
export function decodeEntities(s: string): string {
  const once = decodeOnce(s);
  return /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/i.test(once) ? decodeOnce(once) : once;
}

/** A tag, strictly: "<" then a letter or "/". Leaves "<3" and "x < 5" alone. */
const TAG = /<\/?[a-z][a-z0-9]*\b[^<>]*>/gi;

/**
 * HTML (or HTML-ish text) to plain text. Entities are decoded first, so a
 * string that carries its tags escaped ("&lt;p&gt;") is cleaned too. In
 * `lines` mode, block boundaries become newlines and blank lines go;
 * otherwise everything collapses onto one line.
 */
export function htmlToText(input: string, lines = false): string {
  let s = decodeEntities(input)
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  if (lines) {
    s = s
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(p|li|div|h[1-6]|tr|ol|ul|section|article)\b[^>]*>/gi, "\n");
  }
  s = s.replace(TAG, lines ? "" : " ").replace(/ /g, " ");
  if (!lines) return s.replace(/\s+/g, " ").trim();
  return s
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t\f\v]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function toArray(v: Json): Json[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function isNode(v: Json): v is Node {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** A single-line text value from whatever shape a property arrived in. */
function textOf(v: Json, depth = 0): string {
  if (depth > 3) return "";
  if (typeof v === "string") return htmlToText(v);
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) {
    for (const item of v) {
      const t = textOf(item, depth + 1);
      if (t) return t;
    }
    return "";
  }
  if (isNode(v)) return textOf(v["@value"] ?? v.name ?? v.text, depth + 1);
  return "";
}

/** Joined lines, cut at a line boundary to fit `max`. */
function joinWithin(lines: string[], max: number): string {
  let out = "";
  for (const line of lines) {
    const next = out ? `${out}\n${line}` : line;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Finding the Recipe node
// ---------------------------------------------------------------------------

function typesOf(node: Node): string[] {
  return toArray(node["@type"]).map((t) =>
    String(t).split(/[/:#]/).pop()!.toLowerCase()
  );
}

function collectRecipes(v: Json, out: Node[], depth = 0): void {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(v)) {
    for (const item of v) collectRecipes(item, out, depth + 1);
    return;
  }
  if (!isNode(v)) return;
  if (typesOf(v).includes("recipe")) out.push(v);
  // Not itemListElement: a list of recipes is a category page, and taking
  // its first card would import a recipe nobody linked to.
  for (const key of ["@graph", "mainEntity", "mainEntityOfPage"] as const) {
    if (v[key] !== undefined) collectRecipes(v[key], out, depth + 1);
  }
}

/**
 * Raw newlines and tabs inside JSON strings, escaped — the commonest way a
 * CMS breaks its own JSON-LD. Done with a scan rather than a blanket replace
 * so a newline inside an ingredient string survives as a line break, and one
 * between tokens (where it is legal) is left alone.
 */
function escapeControlCharsInStrings(json: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of json) {
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      else if (ch === "\n") {
        out += "\\n";
        continue;
      } else if (ch === "\t") {
        out += "\\t";
        continue;
      } else if (ch < " ") continue;
    } else if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/**
 * JSON.parse, forgiving the three ways recipe sites most often break it: an
 * HTML comment or CDATA wrapper, raw newlines and tabs inside strings, and
 * trailing commas.
 */
function parseJsonLd(raw: string): Json | null {
  const t = raw
    .trim()
    .replace(/^<!--/, "")
    .replace(/-->$/, "")
    .replace(/^\/\*\s*<!\[CDATA\[\s*\*\//, "")
    .replace(/\/\*\s*\]\]>\s*\*\/$/, "")
    .trim();
  const escaped = escapeControlCharsInStrings(t);
  const attempts = [t, escaped, escaped.replace(/,\s*([}\]])/g, "$1")];
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // try the next repair
    }
  }
  return null;
}

function jsonLdRecipes(html: string): Node[] {
  const found: Node[] = [];
  const re = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(re)) {
    const parsed = parseJsonLd(m[1]);
    if (parsed !== null) collectRecipes(parsed, found);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

function ingredientLines(r: Node): string[] {
  return toArray(r.recipeIngredient ?? r.ingredients)
    .flatMap((item) =>
      typeof item === "string" ? htmlToText(item, true).split("\n") : [textOf(item)]
    )
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Steps, one per line. A HowToSection's name becomes a line of its own
 * ("For the icing:") only when there are several sections, because then it
 * says which bowl the next steps are about; a lone section's name is
 * usually just "Method".
 */
function instructionLines(v: Json, depth = 0, sectioned = false): string[] {
  if (depth > MAX_DEPTH) return [];
  if (typeof v === "string") return htmlToText(v, true).split("\n");
  if (typeof v === "number") return [String(v)];
  if (Array.isArray(v)) {
    const sections = v.filter((item) => isNode(item) && typesOf(item).includes("howtosection"));
    return v.flatMap((item) => instructionLines(item, depth + 1, sections.length > 1));
  }
  if (!isNode(v)) return [];

  const types = typesOf(v);
  if (types.includes("howtosection") || (types.includes("itemlist") && v.itemListElement)) {
    const heading = textOf(v.name);
    const steps = instructionLines(v.itemListElement, depth + 1);
    return sectioned && heading ? [/[:.]$/.test(heading) ? heading : `${heading}:`, ...steps] : steps;
  }
  // A HowToStep, HowToDirection, HowToTip, or something untyped that looks
  // like one. Some sites put the words in `name` and leave `text` empty;
  // others repeat the start of `text` as `name`. `text` wins when present.
  if (v.itemListElement !== undefined && v.text === undefined) {
    return instructionLines(v.itemListElement, depth + 1);
  }
  // One step stays one line, whatever line breaks the site put inside it:
  // the site has already said where its steps begin and end.
  const body = typeof v.text === "string" ? v.text : typeof v.name === "string" ? v.name : v.description;
  return typeof body === "string" ? [htmlToText(body)] : [];
}

/**
 * Minutes from an ISO-8601 duration ("PT1H30M", "P0DT0H20M", "PT0.5H"), or
 * from the human form some sites use instead. Zero is treated as unknown:
 * "PT0S" is what a site's template emits when nobody filled the field in.
 */
export function parseIsoDuration(raw: Json): number | null {
  const s = textOf(raw);
  if (!s) return null;
  const m = s.match(
    /^P(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i
  );
  let minutes: number | null;
  if (m && s.length > 1) {
    const [, w, d, h, min, sec] = m.map((x) => (x ? Number(x) : 0));
    minutes = Math.round(w * 10080 + d * 1440 + h * 60 + min + sec / 60);
  } else {
    minutes = parseDurationMinutes(s);
  }
  return minutes && minutes > 0 && minutes < 100_000 ? minutes : null;
}

/** Servings from recipeYield. Prefers the entry that says "servings". */
function parseYield(v: Json): number | null {
  const candidates = toArray(v);
  const ordered = [
    ...candidates.filter((c) => typeof c === "string" && /serv|people|person|portion/i.test(c)),
    ...candidates,
  ];
  for (const c of ordered) {
    const n = typeof c === "number" ? Math.round(c) : parseServings(textOf(c));
    if (n !== null && n > 0 && n < 1000) return n;
  }
  return null;
}

/**
 * A number from "350 kcal", "20 g", "1,200 calories", "12,5 g", 350. Grams
 * stated in milligrams are converted; energy stated only in kilojoules is
 * converted to kcal. Out-of-range values are dropped rather than clamped —
 * they are a site's typo, not a real recipe.
 */
function parseNutrient(v: Json, kind: "energy" | "grams"): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? bounded(Math.round(v), kind) : null;
  const s = textOf(v)
    .replace(/(\d),(\d{3})\b/g, "$1$2")
    .replace(/(\d),(\d)/g, "$1.$2");
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  let n = Number(m[1]);
  if (kind === "energy" && /\bkj\b/i.test(s) && !/k?cal/i.test(s)) n /= 4.184;
  if (kind === "grams" && /\bmg\b/i.test(s)) n /= 1000;
  return bounded(Math.round(n), kind);
}

function bounded(n: number, kind: "energy" | "grams"): number | null {
  return n >= 0 && n <= (kind === "energy" ? 20_000 : 2_000) ? n : null;
}

const MEAL_PATTERNS: Array<[RegExp, string]> = [
  [/\b(breakfast|brunch)\b/i, "breakfast"],
  [/\blunch\b/i, "lunch"],
  [/\b(dinner|supper|mains?|main (course|dish)|entr[eé]es?)\b/i, "dinner"],
  [/\b(desserts?|puddings?)\b/i, "dessert"],
];

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "for", "in", "of", "on", "or", "the", "to", "with"]);

/** "main course" → "Main Course", "mac and cheese" → "Mac and Cheese"; leaves "BBQ" as written. */
function titleCase(s: string): string {
  return s.replace(/\S+/g, (w, offset: number) => {
    if (w !== w.toLowerCase()) return w;
    if (offset > 0 && SMALL_WORDS.has(w)) return w;
    return w[0].toUpperCase() + w.slice(1);
  });
}

function splitList(v: Json): string[] {
  return toArray(v)
    .flatMap((item) => (typeof item === "string" ? item.split(",") : [textOf(item)]))
    .map((s) => htmlToText(s))
    .filter(Boolean);
}

/**
 * A few tag suggestions, and the meal types the category implies.
 *
 * Kept modest on purpose: `keywords` on most sites is SEO filler ("easy
 * chicken curry recipe, best curry, curry night"), and twelve tags the
 * person has to delete is worse than none. Category and cuisine come first
 * because they are the site's own classification; keywords only fill the
 * remaining room, and only short ones that are not just the dish's name.
 * Category words that became a meal type ("Dinner", "Dessert") are not also
 * suggested as tags — the meal type already says it.
 */
function suggestTagsAndMeals(r: Node, name: string): { tags: string[]; mealType?: string[] } {
  const meals = new Set<string>();
  const categories = splitList(r.recipeCategory).filter((c) => {
    const hit = MEAL_PATTERNS.find(([re]) => re.test(c));
    if (hit) meals.add(hit[1]);
    return !hit;
  });
  const primary = [...categories, ...splitList(r.recipeCuisine)];
  // Sites stuff their keywords with the author's name and with labels like
  // "1 of 5-a-day"; neither is a tag anyone would choose.
  const authors = new Set(
    toArray(r.author).map((a) => tagKey(textOf(a))).filter(Boolean)
  );
  const keywords = splitList(r.keywords).filter(
    (k) =>
      k.split(/\s+/).length <= 3 &&
      !/recipe|\d/i.test(k) &&
      tagKey(k) !== tagKey(name) &&
      !authors.has(tagKey(k))
  );

  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of [...primary, ...keywords]) {
    const t = raw.trim();
    if (t.length < 2 || t.length > 30 || /^\d+$/.test(t)) continue;
    const key = tagKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(titleCase(t));
    if (tags.length >= MAX_TAGS) break;
  }

  let mealType: string[] | undefined;
  const slots = [...meals].filter((m) => m !== "dessert");
  if (slots.length > 0) mealType = meals.has("dessert") ? [...slots, "dessert"] : slots;
  else if (meals.has("dessert")) mealType = ["any", "dessert"];
  return { tags, mealType };
}

function siteName(pageUrl: URL): string {
  return pageUrl.hostname.replace(/^www\./, "");
}

/** The description, then a line about the rating if the page has one. */
function notesFor(r: Node, pageUrl: URL): string {
  const parts: string[] = [];
  const description = typeof r.description === "string" ? htmlToText(r.description, true) : textOf(r.description);
  if (description) parts.push(description.slice(0, MAX_DESCRIPTION));

  const rating = isNode(r.aggregateRating) ? r.aggregateRating : null;
  if (rating) {
    const value = Number(textOf(rating.ratingValue));
    const best = Number(textOf(rating.bestRating)) || 5;
    const count = Number(textOf(rating.ratingCount ?? rating.reviewCount));
    if (Number.isFinite(value) && value > 0) {
      const shown = Math.round(value * 10) / 10;
      parts.push(
        count > 0
          ? `Rated ${shown} out of ${best} by ${count.toLocaleString("en")} ${count === 1 ? "person" : "people"} on ${siteName(pageUrl)}.`
          : `Rated ${shown} out of ${best} on ${siteName(pageUrl)}.`
      );
    }
  }
  return parts.join("\n\n").slice(0, MAX_NOTES);
}

/**
 * Image URLs from `image`, largest declared width first. Sites often list
 * the same photo at several crops and sizes (1×1, 4×3, 16×9), and a
 * thumbnail-sized first entry would otherwise become the cover. Only
 * reordered when every entry declares a width: a bare URL says nothing
 * about its size, so a list with any of those stays in the site's order.
 */
function imageCandidates(v: Json): string[] {
  const found: Array<{ url: string; width: number }> = [];
  const walk = (x: Json, depth: number) => {
    if (depth > 4) return;
    if (typeof x === "string") found.push({ url: x, width: 0 });
    else if (Array.isArray(x)) x.forEach((item) => walk(item, depth + 1));
    else if (isNode(x)) {
      const url = textOf(x.url ?? x.contentUrl ?? x["@id"]);
      if (url) found.push({ url, width: Number(textOf(x.width)) || 0 });
    }
  };
  walk(v, 0);
  if (found.every((f) => f.width > 0)) found.sort((a, b) => b.width - a.width);
  return found.map((f) => f.url);
}

function absoluteHttpUrls(urls: string[], base: URL): string[] {
  const out: string[] = [];
  for (const raw of urls) {
    try {
      const u = new URL(decodeEntities(raw.trim()), base);
      if ((u.protocol === "http:" || u.protocol === "https:") && !out.includes(u.href)) out.push(u.href);
    } catch {
      // not a URL; skip it
    }
  }
  return out;
}

/** Maps a schema.org Recipe node (real, or assembled from microdata) to a draft. */
function draftFrom(r: Node, html: string, pageUrl: URL): { draft: UrlRecipeDraft; imageUrls: string[] } {
  const name = (textOf(r.name) || metaContent(html, "og:title") || titleTag(html)).slice(0, MAX_NAME);

  const prep = parseIsoDuration(r.prepTime);
  let cook = parseIsoDuration(r.cookTime);
  const total = parseIsoDuration(r.totalTime);
  // Only a total: call it cooking time, which is the field people scan for
  // "how long". A total and a prep: the difference is the cooking.
  if (total !== null && cook === null) {
    if (prep === null) cook = total;
    else if (total > prep) cook = total - prep;
  }

  const nutrition = isNode(r.nutrition)
    ? r.nutrition
    : Array.isArray(r.nutrition) && isNode(r.nutrition[0])
      ? (r.nutrition[0] as Node)
      : null;
  const nutrient = (key: string, kind: "energy" | "grams") => {
    const n = nutrition ? parseNutrient(nutrition[key], kind) : null;
    return n === null ? "" : String(n);
  };

  const servings = parseYield(r.recipeYield ?? r.yield);
  const { tags, mealType } = suggestTagsAndMeals(r, name);

  const draft: UrlRecipeDraft = {
    name,
    ingredients: joinWithin(ingredientLines(r), MAX_INGREDIENTS),
    instructions: joinWithin(
      instructionLines(r.recipeInstructions).map((l) => l.trim()).filter(Boolean),
      MAX_INSTRUCTIONS
    ),
    prepTimeMinutes: prep === null ? "" : String(prep),
    cookTimeMinutes: cook === null ? "" : String(cook),
    servings: servings === null ? "" : String(servings),
    sourceUrl: pageUrl.href,
    notes: notesFor(r, pageUrl),
    caloriesPerServing: nutrient("calories", "energy"),
    proteinGrams: nutrient("proteinContent", "grams"),
    carbsGrams: nutrient("carbohydrateContent", "grams"),
    fatGrams: nutrient("fatContent", "grams"),
    // Trailing separator, as RecipeForm does for a saved recipe's tags: it
    // makes every suggestion a committed pill rather than leaving the last
    // one as loose text in the input.
    tags: tags.length ? `${tags.join(", ")}, ` : "",
  };
  if (mealType) draft.mealType = mealType;

  const imageUrls = absoluteHttpUrls(
    [...imageCandidates(r.image), ...imageCandidates(r.thumbnailUrl), metaContent(html, "og:image")].filter(Boolean),
    pageUrl
  );
  return { draft, imageUrls };
}

// ---------------------------------------------------------------------------
// Plain HTML: meta tags, <title>, microdata
// ---------------------------------------------------------------------------

/** The attributes of one start tag, names lower-cased, values decoded. */
function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  // Skip the tag name itself.
  const body = tag.replace(/^<\s*[a-z0-9]+/i, "").replace(/\/?>$/, "");
  for (const m of body.matchAll(re)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

function metaContent(html: string, property: string): string {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    if ((a.property ?? a.name)?.toLowerCase() === property && a.content) return htmlToText(a.content);
  }
  return "";
}

function titleTag(html: string): string {
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  return m ? htmlToText(m[1]) : "";
}

const VOID_TAGS = new Set(["meta", "link", "img", "source", "input", "br", "hr"]);

/**
 * The HTML between a start tag (ending at `from`) and its matching end tag,
 * by counting nested tags of the same name. Bounded, because a page with an
 * unclosed <div> would otherwise scan to the end for every property.
 */
function innerHtml(html: string, tagName: string, from: number): string {
  // One fixed pattern, the name compared in code: tagName never becomes regex
  // source. Searching a slice makes the bound hold even when no tag matches.
  const re = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi;
  const bounded = html.slice(0, from + 200_000);
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(bounded); m; m = re.exec(bounded)) {
    if (m[2].toLowerCase() !== tagName) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index);
  }
  return html.slice(from, Math.min(html.length, from + 2_000));
}

/**
 * The older microdata markup, assembled into the same shape as a JSON-LD
 * Recipe so one mapping serves both. Only the part of the page after the
 * `itemtype=".../Recipe"` element is read, which keeps the site's own
 * `itemprop="name"` (in the header, say) from becoming the recipe's name.
 */
function microdataRecipe(html: string): Node | null {
  const start = html.search(/itemtype\s*=\s*["'][^"']*schema\.org\/Recipe["']/i);
  if (start < 0) return null;
  const scope = html.slice(start);

  const props = new Map<string, string[]>();
  const re = /<([a-z][a-z0-9]*)\b[^>]*\bitemprop\s*=\s*["']([^"']*)["'][^>]*>/gi;
  for (const m of scope.matchAll(re)) {
    const tagName = m[1].toLowerCase();
    const attrs = parseAttrs(m[0]);
    const value =
      attrs.content ??
      attrs.datetime ??
      (VOID_TAGS.has(tagName) ? (attrs.src ?? attrs.href ?? "") : innerHtml(scope, tagName, m.index! + m[0].length));
    for (const raw of m[2].trim().split(/\s+/)) {
      // "ingredients" is the pre-2014 name; sites mix the two on one page.
      const prop = raw === "ingredients" ? "recipeIngredient" : raw;
      const list = props.get(prop) ?? [];
      list.push(value);
      props.set(prop, list);
    }
  }

  const ingredients = props.get("recipeIngredient") ?? [];
  if (ingredients.length === 0) return null;
  const first = (key: string) => props.get(key)?.[0];
  return {
    "@type": "Recipe",
    name: first("name"),
    description: first("description"),
    recipeIngredient: ingredients,
    recipeInstructions: props.get("recipeInstructions"),
    prepTime: first("prepTime"),
    cookTime: first("cookTime"),
    totalTime: first("totalTime"),
    recipeYield: props.get("recipeYield"),
    recipeCategory: props.get("recipeCategory"),
    recipeCuisine: props.get("recipeCuisine"),
    image: props.get("image"),
    nutrition: {
      calories: first("calories"),
      proteinContent: first("proteinContent"),
      carbohydrateContent: first("carbohydrateContent"),
      fatContent: first("fatContent"),
    },
  };
}

// ---------------------------------------------------------------------------

/**
 * The recipe on this page, or null when there is none Pickl can read.
 * `pageUrl` is where the page was fetched from: relative image links are
 * resolved against it and it becomes the draft's source URL.
 */
export function extractRecipe(html: string, pageUrl: URL): ExtractedRecipe | null {
  const recipes = jsonLdRecipes(html);
  // Several Recipe nodes happen (a main recipe plus "you might also like"):
  // the first that actually has ingredients is the one the page is about.
  const best =
    recipes.find((r) => toArray(r.recipeIngredient ?? r.ingredients).length > 0) ?? recipes[0];
  if (best) {
    const { draft, imageUrls } = draftFrom(best, html, pageUrl);
    if (draft.name || draft.ingredients || draft.instructions) {
      return { draft, imageUrls, via: "json-ld" };
    }
  }

  const micro = microdataRecipe(html);
  if (micro) {
    const { draft, imageUrls } = draftFrom(micro, html, pageUrl);
    return { draft, imageUrls, via: "microdata" };
  }
  return null;
}
