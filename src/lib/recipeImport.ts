import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { recipes } from "@/db/schema";
import { recipeSchema } from "@/lib/validators";
import { canEditRecipe, canEditSharedRecipes, type SessionUser } from "@/lib/permissions";
import { createRecipe, existingSourceUrls } from "@/lib/recipes";
import { addRecipePhoto, hasRecipePhotos, MAX_PHOTOS_PER_RECIPE } from "@/lib/recipeImages";
import { MAX_IMAGE_BYTES } from "@/lib/imageFile";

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
   * Import recipes whose source URL the household already has. Off by
   * default: re-running a scrape is the normal case, and silently doubling
   * the jar is not what anyone wants from it.
   */
  allowDuplicates?: boolean;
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

  const wantedUrls = parsed
    .filter((p) => p.result.success)
    .map((p) => (p.result.success ? p.result.data.sourceUrl : null))
    .filter((u): u is string => Boolean(u));

  const alreadyHave = options.allowDuplicates
    ? new Set<string>()
    : existingSourceUrls(householdId, wantedUrls);

  // Tracks URLs seen within this batch too, so a file containing the same
  // recipe twice imports it once.
  const seenInBatch = new Set<string>();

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

    const url = data.sourceUrl || "";
    if (url && (alreadyHave.has(url) || seenInBatch.has(url))) {
      const row: ImportRowResult = {
        index,
        name: data.name,
        status: "skipped",
        reason: "Already in the jar, by source URL.",
      };
      // A recipe imported before photos existed, or without them, gets them
      // now. Only one with no photos at all, so a re-import never adds the
      // same photo twice or undoes someone's choice of which to keep, and
      // only one this person could have edited by hand.
      if (photos.files.length > 0 && !seenInBatch.has(url)) {
        const target = photoTargetFor(user, householdId, url);
        if (target) {
          const stored = storePhotos(target, photos.files, user.id);
          row.photos = stored.count;
          row.photoProblems = [...photos.problems, ...stored.problems];
          if (stored.count > 0) row.reason = `Already in the jar; added ${stored.count} photo(s) to it.`;
        }
      }
      if (url) seenInBatch.add(url);
      rows.push(row);
      continue;
    }
    if (url) seenInBatch.add(url);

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

/** Base64 for the largest photo allowed, plus room for a data: prefix. */
const MAX_PHOTO_BASE64 = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64;

/**
 * The photos a row carries, decoded: `photos: [{ data: "<base64>" }, …]`,
 * cover first. `data` may also be a whole data: URL. Any `contentType`
 * alongside is ignored, since the bytes say what the image is.
 *
 * Separate from recipeSchema on purpose: photos are not a column, and keeping
 * them out of the schema keeps them out of POST /api/recipes, where a JSON
 * body full of base64 is the wrong way to add a photo.
 */
function readPhotos(item: unknown): { files: Buffer[]; problems: string[] } {
  const files: Buffer[] = [];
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
    const base64 = raw.startsWith("data:") ? raw.slice(raw.indexOf(",") + 1) : raw;
    files.push(Buffer.from(base64, "base64"));
  }
  return { files, problems };
}

/** Adds photos to a recipe in order, reporting any the checks refused. */
function storePhotos(recipeId: string, files: Buffer[], userId: string): { count: number; problems: string[] } {
  let count = 0;
  const problems: string[] = [];
  files.forEach((file, i) => {
    const added = addRecipePhoto(recipeId, file, userId);
    if (added.ok) count++;
    else problems.push(`Photo ${i + 1}: ${added.error}`);
  });
  return { count, problems };
}

/**
 * Which recipe already here, by source URL, should receive a re-import's
 * photos: one this user may edit that has none yet. The oldest, if several.
 */
function photoTargetFor(user: SessionUser, householdId: string, url: string): string | null {
  const candidates = db
    .select()
    .from(recipes)
    .where(and(eq(recipes.householdId, householdId), eq(recipes.sourceUrl, url)))
    .orderBy(recipes.createdAt)
    .all();
  for (const recipe of candidates) {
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

/**
 * Pulls the recipe array out of a submitted payload.
 *
 * Accepts a bare array (what the scraper writes) or an object wrapping one
 * under `recipes` (what Pickl's own export writes, so the file can carry a
 * version alongside the data). Anything else is rejected by name, because
 * "Invalid input" on a file you just exported is a maddening message.
 */
export function readRecipeArray(
  body: unknown
): { ok: true; items: unknown[] } | { ok: false; error: string } {
  if (Array.isArray(body)) return { ok: true, items: body };

  if (body && typeof body === "object" && "recipes" in body) {
    const inner = (body as { recipes?: unknown }).recipes;
    if (Array.isArray(inner)) return { ok: true, items: inner };
    return { ok: false, error: 'The "recipes" property is not a list of recipes.' };
  }

  return {
    ok: false,
    error:
      "Expected a list of recipes, or an object with a \"recipes\" list — which is what Pickl's own export gives you.",
  };
}
