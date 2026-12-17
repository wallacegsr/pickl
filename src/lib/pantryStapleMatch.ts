import { guessAisle } from "@/lib/aisles";

/**
 * Which shopping-list lines a household's "always in the cupboard" staples
 * cover. Pure, so the browser, the export and the API all decide it the same
 * way; the storage side is src/lib/pantryStaples.ts.
 */

export interface StapleLike {
  id: string;
  name: string;
  /** foodKey(name) — see src/lib/ingredientParse.ts. */
  nameKey: string;
}

/** True when `needle`'s words appear in `hay`'s, whole and consecutive. */
function containsWords(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * The staple that covers a line's food key, or null.
 *
 * The rule, in order:
 *
 *  - the same key always matches: staple "olive oil" covers "2 tbsp extra
 *    virgin olive oil" (both are "olive oil");
 *  - otherwise the staple's words must appear in the line's as whole,
 *    consecutive words — "sea salt" contains "salt", "salted butter" does not
 *    (it says "salted"), and single-word staples get no special treatment;
 *  - AND the two must be the same kind of food, judged by the built-in aisle
 *    guess. A qualifier that moves a food to another aisle makes it a
 *    different food: "red pepper" is a vegetable, not the "pepper" in the
 *    grinder; "garlic powder" is not "garlic"; "peanut butter" is not
 *    "butter"; "coconut milk" is not "milk". "Black pepper", "sesame oil" and
 *    "self-raising flour" stay in their staple's aisle, so they match.
 *
 * The built-in guess, not the household's aisle corrections: this asks what a
 * food *is*, and moving sea salt to a different shelf should not suddenly put
 * it back on the list.
 *
 * Why this leans towards not matching: a wrong match hides something you
 * needed from the list, and you find out at home; a missed match leaves salt
 * on the list, and you find out in the shop. The second is cheaper.
 *
 * When several staples match, the longest wins, so the one named is the most
 * specific ("black pepper" over "pepper").
 */
export function stapleFor<T extends StapleLike>(lineKey: string, staples: readonly T[]): T | null {
  if (!lineKey || staples.length === 0) return null;
  const words = lineKey.split(" ");
  let best: T | null = null;
  let lineAisle: string | null = null;
  for (const staple of staples) {
    if (!staple.nameKey) continue;
    if (best && best.nameKey.length >= staple.nameKey.length) continue;
    if (staple.nameKey === lineKey) {
      best = staple;
      continue;
    }
    if (!containsWords(words, staple.nameKey.split(" "))) continue;
    lineAisle ??= guessAisle(lineKey);
    if (guessAisle(staple.nameKey) === lineAisle) best = staple;
  }
  return best;
}

/**
 * Memoises stapleFor per key for one render or one export: a week's list asks
 * about "salt" a dozen times.
 */
export function stapleMatcher<T extends StapleLike>(staples: readonly T[]): (lineKey: string) => T | null {
  const cache = new Map<string, T | null>();
  return (lineKey) => {
    if (!cache.has(lineKey)) cache.set(lineKey, stapleFor(lineKey, staples));
    return cache.get(lineKey) ?? null;
  };
}

/**
 * Offered when a household has no staples yet. "Black pepper" rather than
 * "pepper": a recipe's "2 peppers" has the key "pepper" too, and an exact key
 * always matches, so a bare "pepper" staple would hide the vegetables.
 */
export const SUGGESTED_STAPLES = ["Salt", "Black pepper", "Olive oil", "Sugar", "Flour"];
