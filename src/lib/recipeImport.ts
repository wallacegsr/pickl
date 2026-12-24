import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { recipes } from "@/db/schema";
import { recipeSchema } from "@/lib/validators";
import { canEditRecipe, canEditSharedRecipes, type SessionUser } from "@/lib/permissions";
import { createRecipe, existingSourceUrls, findSameRecipe, type RecipeInput } from "@/lib/recipes";
import { addRecipePhoto, hasRecipePhotos, MAX_PHOTOS_PER_RECIPE, setRecipePhotoThumb } from "@/lib/recipeImages";
import { MAX_IMAGE_BYTES } from "@/lib/imageFile";
import { pointsAtOneRecipe } from "@/lib/sourceUrl";
import { tagKey } from "@/lib/tagNames";

/**
 * Bulk recipe import.
 *
 * The accepted format is an array of exactly what `POST /api/recipes` takes,
 * which is deliberate rather than convenient: the recipe scraper already
 * writes that shape, so importing needs no mapping layer, and the validation
 * is the same `recipeSchema` a hand-typed recipe goes through. A separate
 * import schema would be a second definition of what a recipe is.
 *
 * This also exists to retire the scraper writing SQLite directly. That path
 * has to guess a household — and a recipe with no household belongs to nobody
 * and is invisible to every user — and it bypasses the household-aware tag
 * matching in `ensureTag`, so it can duplicate tags a household already has.
 */

export interface ImportRowResult {
  /** Position in the submitted array, so a caller can point at the bad one. */
  index: number;
  name: string | null;
  status: "imported" | "skipped" | "failed";
  /** Why, for the two statuses that are not "imported". */
  reason?: string;
  /** Photos stored for this row: on the new recipe, or added to the one already here. */
  photos?: number;
  /** Photos in the file that were refused, and why. */
  photoProblems?: string[];
}

export interface ImportSummary {
  imported: number;
  skipped: number;
  failed: number;
  /** Photos stored across the whole batch. */
  photos: number;
  rows: ImportRowResult[];
}

export interface ImportOptions {
  /**
   * Forces every recipe to this visibility, whatever the file says.
   *
   * Without it a file written elsewhere decides whether recipes land in the
   * household's shared pool — which is a permission question, not the file's
   * to answer.
   */
  visibility?: "shared" | "private";
  /**
   * Import recipes the jar already has, going by source URL, or by name and
   * content for one without. Off by default: running the same file again is
   * the normal case, and silently doubling the jar is not what anyone wants
   * from it.
   */
  allowDuplicates?: boolean;
  /**
   * Source URLs that earlier parts of the same file have just added. A file
   * is sent in parts, and one page can hold two recipes (a cake and its
   * frosting): without this the second part's would look like a recipe the
   * jar had all along. The same name from the same page is still a duplicate.
   */
  addedUrls?: string[];
}

/**
 * Validates and inserts a batch, reporting on every row.
 *
 * One row's problem never stops the others. An import of forty recipes where
 * three have an unparseable time should store thirty-seven and say which three
 * it did not — refusing the batch would mean hand-editing a file to find out
 * what a validator already knows.
 */
export function importRecipes(
  user: SessionUser,
  householdId: string,
  items: unknown[],
  options: ImportOptions = {}
): ImportSummary {
  const rows: ImportRowResult[] = [];

  // Parsed up front so duplicate detection is one query rather than one per
  // row, and so a caller learns about a permission problem before anything is
  // written rather than halfway through.
  const parsed = items.map((item, index) => {
    const result = recipeSchema.safeParse(item);
    return { index, result };
  });

  // Which recipes the jar has from each address: `before` this file, where
  // the address alone settles it, and including what this file has added.
  const inJar = existingSourceUrls(
    householdId,
    user.id,
    parsed.flatMap((p) => (p.result.success ? [recipeAddress(p.result.data.sourceUrl)] : []))
  );
  const before = new Set(inJar.keys());
  for (const url of options.addedUrls ?? []) before.delete(url);

  for (const { index, result } of parsed) {
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue?.path.join(".");
      rows.push({
        index,
        name: readName(items[index]),
        status: "failed",
        reason: field ? `${field}: ${issue?.message}` : (issue?.message ?? "Invalid recipe"),
      });
      continue;
    }

    const data = { ...result.data };
    if (options.visibility) data.visibility = options.visibility;

    if (data.visibility === "shared" && !canEditSharedRecipes(user)) {
      rows.push({
        index,
        name: data.name,
        status: "failed",
        reason: "Only admins can add shared recipes — import these as private instead.",
      });
      continue;
    }

    const photos = readPhotos(items[index]);

    const url = recipeAddress(data.sourceUrl);
    const nameKey = tagKey(data.name);
    const same = options.allowDuplicates
      ? null
      : url
        ? before.has(url) || inJar.get(url)?.has(nameKey)
          ? { how: "by source URL", target: () => photoTargetFor(user, householdId, url, nameKey) }
          : null
        : sameWords(user, householdId, data);
    if (same) {
      const row: ImportRowResult = {
        index,
        name: data.name,
        status: "skipped",
        reason: `Already in the jar, ${same.how}.`,
      };
      // A recipe imported before photos existed, or without them, gets them
      // now. Only one with no photos at all, so a re-import never adds the
      // same photo twice or undoes someone's choice of which to keep, and
      // only one this person could have edited by hand.
      if (photos.files.length > 0) {
        const target = same.target();
        if (target) {
          const stored = storePhotos(target, photos.files, user.id);
          row.photos = stored.count;
          row.photoProblems = [...photos.problems, ...stored.problems];
          if (stored.count > 0) row.reason = `Already in the jar; added ${stored.count} photo(s) to it.`;
        }
      }
      rows.push(row);
      continue;
    }
    if (url) inJar.set(url, (inJar.get(url) ?? new Set()).add(nameKey));

    const created = createRecipe({ householdId, actingUserId: user.id, data });
    const row: ImportRowResult = { index, name: data.name, status: "imported" };
    if (created && (photos.files.length > 0 || photos.problems.length > 0)) {
      const stored = storePhotos(created.id, photos.files, user.id);
      row.photos = stored.count;
      row.photoProblems = [...photos.problems, ...stored.problems];
    }
    rows.push(row);
  }

  return {
    imported: rows.filter((r) => r.status === "imported").length,
    skipped: rows.filter((r) => r.status === "skipped").length,
    failed: rows.filter((r) => r.status === "failed").length,
    photos: rows.reduce((n, r) => n + (r.photos ?? 0), 0),
    rows,
  };
}

/** A source URL that identifies a recipe, or "" when it is only a site's front page. */
function recipeAddress(sourceUrl: string | null | undefined): string {
  return sourceUrl && pointsAtOneRecipe(sourceUrl) ? sourceUrl : "";
}

/** For a recipe with no address of its own: one here with the same name and the same words. */
function sameWords(user: SessionUser, householdId: string, data: RecipeInput) {
  const recipe = findSameRecipe(householdId, user.id, data);
  if (!recipe) return null;
  return {
    how: "with the same ingredients or method",
    target: () => (canEditRecipe(user, recipe) && !hasRecipePhotos(recipe.id) ? recipe.id : null),
  };
}

interface RowPhoto {
  data: Buffer;
  thumb: Buffer | null;
}

/** Base64 for the largest photo allowed, plus room for a data: prefix. */
const MAX_PHOTO_BASE64 = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64;

/**
 * The photos a row carries, decoded: `photos: [{ data: "<base64>" }, …]`,
 * cover first. `data` may also be a whole data: URL. Any `contentType`
 * alongside is ignored, since the bytes say what the image is. `thumb`, the
 * same photo made small, is what the import page adds: only a browser can
 * make one, and without it every tile loads the full photo.
 *
 * Separate from recipeSchema on purpose: photos are not a column, and keeping
 * them out of the schema keeps them out of POST /api/recipes, where a JSON
 * body full of base64 is the wrong way to add a photo.
 */
function readPhotos(item: unknown): { files: RowPhoto[]; problems: string[] } {
  const files: RowPhoto[] = [];
  const problems: string[] = [];
  const list = item && typeof item === "object" ? (item as { photos?: unknown }).photos : undefined;
  if (list === undefined || list === null) return { files, problems };
  if (!Array.isArray(list)) return { files, problems: ["photos is not a list."] };

  for (const [i, entry] of list.entries()) {
    if (files.length >= MAX_PHOTOS_PER_RECIPE) {
      problems.push(`Only the first ${MAX_PHOTOS_PER_RECIPE} photos are kept.`);
      break;
    }
    const raw = entry && typeof entry === "object" ? (entry as { data?: unknown }).data : undefined;
    if (typeof raw !== "string" || !raw) {
      problems.push(`Photo ${i + 1} has no data.`);
      continue;
    }
    if (raw.length > MAX_PHOTO_BASE64) {
      problems.push(`Photo ${i + 1} is over ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
      continue;
    }
    const small = (entry as { thumb?: unknown }).thumb;
    files.push({
      data: fromBase64(raw),
      thumb: typeof small === "string" && small.length <= MAX_PHOTO_BASE64 ? fromBase64(small) : null,
    });
  }
  return { files, problems };
}

function fromBase64(text: string): Buffer {
  return Buffer.from(text.startsWith("data:") ? text.slice(text.indexOf(",") + 1) : text, "base64");
}

/** Adds photos to a recipe in order, reporting any the checks refused. */
function storePhotos(recipeId: string, files: RowPhoto[], userId: string): { count: number; problems: string[] } {
  let count = 0;
  const problems: string[] = [];
  files.forEach((file, i) => {
    const added = addRecipePhoto(recipeId, file.data, userId);
    if (!added.ok) {
      problems.push(`Photo ${i + 1}: ${added.error}`);
      return;
    }
    count++;
    // One that is refused is no loss: the full photo stands in for it.
    if (file.thumb) setRecipePhotoThumb(recipeId, added.photo.id, file.thumb);
  });
  return { count, problems };
}

/**
 * Which recipe already here, by source URL, should receive a re-import's
 * photos: one this user may edit that has none yet. When the page gave
 * several, the one with the same name, so a frosting's photo doesn't land on
 * the cake.
 */
function photoTargetFor(user: SessionUser, householdId: string, url: string, nameKey: string): string | null {
  const candidates = db
    .select()
    .from(recipes)
    .where(and(eq(recipes.householdId, householdId), eq(recipes.sourceUrl, url)))
    .orderBy(recipes.createdAt)
    .all();
  const named = candidates.filter((r) => tagKey(r.name) === nameKey);
  for (const recipe of candidates.length > 1 && named.length > 0 ? named : candidates) {
    if (canEditRecipe(user, recipe) && !hasRecipePhotos(recipe.id)) return recipe.id;
  }
  return null;
}

/**
 * A name to report a failed row by, dug out of input that did not validate.
 *
 * A row that failed has no parsed name, and "row 17 failed" is a worse message
 * than "Chilli failed" when the point is to find it in the file.
 */
function readName(item: unknown): string | null {
  if (item && typeof item === "object" && "name" in item) {
    const name = (item as { name?: unknown }).name;
    if (typeof name === "string" && name.trim()) return name.trim().slice(0, 120);
  }
  return null;
}
