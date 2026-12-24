import { tagKey } from "@/lib/tagNames";
import { parseDurationMinutes, parseServings } from "@/lib/recipeText";
import { cleanSourceUrl } from "@/lib/sourceUrl";
import { looksLikeGzip, looksLikeZip, readZip, unpack, ZipError, type ZipEntry } from "@/lib/zip";

/**
 * Reads an export from Paprika Recipe Manager.
 *
 * "Paprika Recipe Format" is a .paprikarecipes file: a zip holding one
 * .paprikarecipe per recipe, each of which is gzipped JSON. Paprika publishes
 * no description of the JSON. What is here follows what other programs that
 * read it rely on, and takes nothing for granted: any field may be missing,
 * null or a different type, and only a recipe with no name is refused.
 *
 * What Pickl has a field for goes in it. What it has none for (difficulty, a
 * rating, "serves 4 to 6", most of a nutrition label) is written into the
 * recipe's notes, so nothing the person typed is lost by moving.
 *
 * A rating goes in the notes too, rather than becoming a Pickl rating: those
 * belong to a cook on a date, and inventing one would put meals nobody ate
 * into the reports.
 */

/** The largest one recipe may unpack to. Its photos are inside it. */
const MAX_RECIPE_BYTES = 200 * 1024 * 1024;

type Fields = Record<string, unknown>;

/** What recipeSchema takes, before the choices made for the whole file. */
export interface PaprikaRecipe {
  name: string;
  ingredients: string;
  instructions: string;
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  servings: number | null;
  caloriesPerServing: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  sourceUrl: string;
  notes: string;
  tags: string[];
  mealType?: string[];
}

export interface PaprikaRow {
  recipe: PaprikaRecipe;
  /** Base64, cover first, as they are in the file. */
  photos: string[];
  /** In Paprika's trash, which people don't expect to get back. */
  trashed: boolean;
}

export interface PaprikaFile {
  count: number;
  /** What the export calls a recipe, for when it can't be read to find out. */
  label(index: number): string | null;
  read(index: number): Promise<PaprikaRow>;
}

/**
 * Opens a file if it is a Paprika export, going by its contents: phones and
 * mail apps rename files, and add ".zip" to this one. Null when it is neither
 * a zip nor gzipped, so might be JSON.
 */
export async function openPaprikaFile(file: Blob): Promise<PaprikaFile | null> {
  if (await looksLikeGzip(file)) {
    // One recipe on its own, as Paprika shares them.
    return { count: 1, label: () => null, read: () => readRecipe(file) };
  }
  if (!(await looksLikeZip(file))) return null;

  const entries = await readZip(file);
  const recipes = entries.filter((e) => /\.paprikarecipe$/i.test(e.name) && isVisible(e));
  if (recipes.length === 0) throw new ZipError(whatElse(entries));
  return {
    count: recipes.length,
    label: (index) => recipes[index]!.name.split("/").at(-1)!.replace(/\.paprikarecipe$/i, ""),
    read: async (index) => readRecipe(new Blob([await recipes[index]!.read(MAX_RECIPE_BYTES)] as BlobPart[])),
  };
}

/** Not one of the "._Name" copies macOS adds when it makes a zip. */
function isVisible(entry: ZipEntry): boolean {
  return !entry.name.split("/").at(-1)!.startsWith(".");
}

function whatElse(entries: ZipEntry[]): string {
  if (entries.some((e) => /\.paprikarecipes$/i.test(e.name))) {
    return "That zip has a Paprika export inside it. Unzip it, then choose the .paprikarecipes file.";
  }
  if (entries.some((e) => /\.html?$/i.test(e.name))) {
    return "That looks like an HTML export. In Paprika, export again and choose Paprika Recipe Format.";
  }
  return "That zip has no Paprika recipes in it.";
}

async function readRecipe(packed: Blob): Promise<PaprikaRow> {
  const bytes = await unpack(packed, "gzip", MAX_RECIPE_BYTES);
  let fields: unknown;
  try {
    fields = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fields = null;
  }
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new ZipError("It isn't a recipe Pickl can read.");
  }
  return fromPaprika(fields as Fields);
}

// ---------------------------------------------------------------------------
// One recipe
// ---------------------------------------------------------------------------

export function fromPaprika(fields: Fields): PaprikaRow {
  const line = (key: string) => str(fields[key]).replace(/\s+/g, " ").trim();
  const prose = (key: string) => plainText(str(fields[key]));
  /** Short facts for the end of the notes. */
  const facts: string[] = [];

  const prep = duration(line("prep_time"));
  let cook = duration(line("cook_time"));
  const total = duration(line("total_time"));
  if (prep.unread) facts.push(`Prep time: ${line("prep_time")}`);
  if (cook.unread) facts.push(`Cook time: ${line("cook_time")}`);
  if (total.minutes !== null && cook.minutes === null && !cook.unread && total.minutes > (prep.minutes ?? 0)) {
    // Only a total, or a total and a prep: the rest is the cooking, as for a recipe from a link.
    cook = { minutes: total.minutes - (prep.minutes ?? 0), unread: false };
    if (total.unread) facts.push(`Total time: ${line("total_time")}`);
  } else if (total.unread || (total.minutes !== null && total.minutes !== (prep.minutes ?? 0) + (cook.minutes ?? 0))) {
    // It includes something else, usually resting or chilling.
    facts.push(`Total time: ${line("total_time")}`);
  }

  const servings = line("servings");
  const serves = parseServings(servings);
  if (servings && !/^(serves|servings?|makes|yields?)?\s*:?\s*\d+\s*(servings?|people|persons?|portions?)?\.?$/i.test(servings)) {
    // "Makes 2 loaves" says it by itself.
    facts.push(/^(makes|yields?)\b/i.test(servings) ? servings : `Servings: ${servings.replace(/^(serves|servings?)\b[\s:]*|\s*servings?\.?$/gi, "")}`);
  }

  const nutritionText = prose("nutritional_info");
  const { values: nutrition, complete } = readNutrition(nutritionText);

  const { sourceUrl, unusable } = address(line("source_url"));
  const source = line("source");
  if (source && !sameSite(source, sourceUrl)) facts.unshift(`Source: ${source}`);
  if (unusable) facts.unshift(`Source: ${unusable}`);

  const difficulty = line("difficulty");
  if (difficulty) facts.push(`Difficulty: ${difficulty}`);
  const rating = Number(fields.rating);
  if (rating >= 1 && rating <= 5) facts.push(`Rated ${rating} out of 5 in Paprika`);

  const { tags, mealType } = sortCategories(fields.categories);

  return {
    recipe: {
      name: line("name").slice(0, 300),
      ingredients: prose("ingredients"),
      instructions: prose("directions"),
      prepTimeMinutes: prep.minutes,
      cookTimeMinutes: cook.minutes,
      servings: serves && serves > 0 ? serves : null,
      ...nutrition,
      sourceUrl,
      notes: [
        prose("description"),
        prose("notes"),
        facts.join("\n"),
        nutritionText && !complete ? `Nutrition:\n${nutritionText}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      tags,
      ...(mealType ? { mealType } : {}),
    },
    photos: photosOf(fields),
    trashed: fields.in_trash === true,
  };
}

/** A field's text: some are numbers in some versions, and any may be null. */
function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

/**
 * Paprika's text without its markup, which is a kind of Markdown. Pickl shows
 * text as it is typed, so the marks would only be in the way. Headings become
 * the "Sauce:" form both apps use for a part of a recipe.
 */
export function plainText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw) => {
      let line = raw.trim();
      // A photo in the middle of the method; the photo itself comes separately.
      const bare = line.replace(/[ \t]*!?\[photo:[^\]\n]*\]/gi, "").trim();
      if (line && !bare) return null;
      line = bare
        .replace(/\[recipe:([^\]\n]*)\]/gi, "$1")
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_, label: string, url: string) =>
          label.trim() === url ? url : `${label} (${url})`
        )
        .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
        // Not "2 * 3", "flour*" or "a_file_name": only marks that hug a phrase.
        .replace(/(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])/g, "$1")
        .replace(/(?<![\w_])_(?=[^\s_])([^_]*[^\s_])_(?![\w_])/g, "$1");
      const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
      return heading ? heading[1]!.replace(/:?$/, ":") : line;
    })
    .filter((line) => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A typed time in minutes, and whether it said more than that ("20 min plus overnight"). */
function duration(text: string): { minutes: number | null; unread: boolean } {
  if (!text) return { minutes: null, unread: false };
  const minutes = parseDurationMinutes(text);
  if (minutes === null) return { minutes: null, unread: true };
  const rest = text.toLowerCase().replace(/days?|hours?|hrs?|minutes?|mins?|about|approx(imately)?|\band\b|\bto\b|[dhm]\b/g, "");
  // No time at all is what an empty clock says, not a claim that it takes none.
  return { minutes: minutes || null, unread: /[a-z]/.test(rest) };
}

/** An address Pickl can link to, or the text back when it isn't one. */
function address(text: string): { sourceUrl: string; unusable: string } {
  if (!text) return { sourceUrl: "", unusable: "" };
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (/^https?:$/.test(url.protocol) && url.hostname.includes(".")) {
      return { sourceUrl: cleanSourceUrl(url).href, unusable: "" };
    }
  } catch {
    // Not an address: "Mum's blue folder".
  }
  return { sourceUrl: "", unusable: text };
}

/** Whether the source's name only repeats its address ("Seriouseats.com"). */
function sameSite(source: string, sourceUrl: string): boolean {
  if (!sourceUrl) return false;
  const squash = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  return squash(source) === squash(sourceUrl) || squash(source) === squash(new URL(sourceUrl).hostname);
}

const MEALS: ReadonlyArray<[RegExp, string]> = [
  [/^(breakfasts?|brunch(es)?)$/i, "breakfast"],
  [/^lunch(es)?$/i, "lunch"],
  [/^(dinners?|suppers?|mains?|main (courses?|dish(es)?)|entr[eé]es?)$/i, "dinner"],
  [/^(desserts?|puddings?)$/i, "dessert"],
];

/**
 * Categories as tags, except the ones that are a meal, which Pickl has a
 * field for. Only a category that is nothing but a meal counts: "Dinner" is
 * one, "Dinner party" and "Lunch box ideas" are tags like any other.
 */
function sortCategories(value: unknown): { tags: string[]; mealType?: string[] } {
  const names = (Array.isArray(value) ? value : []).map((c) => str(c).replace(/[\s,]+/g, " ").trim()).filter(Boolean);
  const meals = new Set<string>();
  const tags = new Map<string, string>();
  for (const name of names) {
    const meal = MEALS.find(([pattern]) => pattern.test(name));
    if (meal) meals.add(meal[1]);
    else if (!tags.has(tagKey(name))) tags.set(tagKey(name), name);
  }
  const slots = [...meals].filter((m) => m !== "dessert");
  const mealType = meals.has("dessert") ? [...(slots.length ? slots : ["any"]), "dessert"] : slots;
  return { tags: [...tags.values()], ...(mealType.length ? { mealType } : {}) };
}

// ---------------------------------------------------------------------------
// Nutrition
// ---------------------------------------------------------------------------

type Nutrition = Pick<PaprikaRecipe, "caloriesPerServing" | "proteinGrams" | "carbsGrams" | "fatGrams">;

const NUTRIENTS: ReadonlyArray<[RegExp, keyof Nutrition]> = [
  [/^(calories|calorie|kcal|energy)$/, "caloriesPerServing"],
  [/^protein$/, "proteinGrams"],
  [/^(total )?(carbs?|carbohydrates?)$/, "carbsGrams"],
  [/^(total )?fat$/, "fatGrams"],
];

/**
 * The four numbers Pickl keeps, out of a nutrition label typed or clipped as
 * text ("Calories: 350kcal, Fat: 12g", or one to a line, or "350 calories").
 * `complete` is false when it said anything more, so the text is worth
 * keeping. Figures for a whole recipe are left alone: Pickl's are per serving.
 */
export function readNutrition(text: string): { values: Nutrition; complete: boolean } {
  const values: Nutrition = { caloriesPerServing: null, proteinGrams: null, carbsGrams: null, fatGrams: null };
  if (!text) return { values, complete: true };
  if (/\b(whole|entire|per recipe|per 100|total recipe)\b/i.test(text)) return { values, complete: false };

  let complete = true;
  const parts = text
    .replace(/(\d),(\d{3})\b/g, "$1$2")
    .split(/[\n,;|•·]+/)
    .map((p) => p.trim().toLowerCase().replace(/\.$/, ""))
    .filter((p) => p && !/^(nutrition(al)?( info(rmation)?| facts)?|(amount )?per serving):?$/.test(p));
  for (const part of parts) {
    // "Fat: 12g", or "12g fat".
    const labelled = part.match(/^([a-z ]+?)\s*[:=-]?\s*(\d+(?:\.\d+)?)\s*(kcal|cals?|calories|kj|mg|g|grams?)?$/);
    const counted = labelled ? null : part.match(/^(\d+(?:\.\d+)?)\s*(kj|mg|g|grams?)?\s*(?:of )?([a-z ]+)$/);
    const [label, n, unit] = labelled
      ? [labelled[1], labelled[2], labelled[3]]
      : [counted?.[3], counted?.[1], counted?.[2]];
    const field = label && NUTRIENTS.find(([pattern]) => pattern.test(label.trim()))?.[1];
    const energy = field === "caloriesPerServing";
    const amount = Math.round(Number(n));
    const fits = energy ? !/^(kj|mg|g|grams?)$/.test(unit ?? "") && amount <= 20_000 : /^(g|grams?)?$/.test(unit ?? "") && amount <= 2_000;
    if (field && fits && values[field] === null) values[field] = amount;
    else complete = false;
  }
  return { values, complete };
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

/**
 * A recipe's photos, cover first.
 *
 * `photo_data` is a small square cut from the main photo. When the main photo
 * is there whole, in `photo_large` or as the one of `photos` that names, the
 * square is dropped: the same picture twice, once cropped, is not a gallery.
 */
function photosOf(fields: Fields): string[] {
  const list = (Array.isArray(fields.photos) ? fields.photos : [])
    .filter((p): p is Fields => Boolean(p) && typeof p === "object")
    .map((p) => ({ file: str(p.filename), data: imageData(p.data) }))
    .filter((p) => p.data);
  const large = imageData(fields.photo_large);
  const main = large || list.find((p) => p.file && p.file === fields.photo_large)?.data || imageData(fields.photo_data);
  return [...new Set([main, ...list.map((p) => p.data)])].filter(Boolean);
}

/** Base64 if that is what it is; the same fields can hold a file's name. */
function imageData(value: unknown): string {
  const text = str(value);
  return text.length > 200 && /^[A-Za-z0-9+/]{100}/.test(text) ? text.replace(/\s+/g, "") : "";
}
