import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { recipeImages } from "@/db/schema";
import { inspectImage } from "@/lib/imageFile";

/**
 * Recipe photos: the one place their rows are written and read.
 *
 * Nothing here checks who is asking. Callers find the recipe through the
 * household-scoped lookups first (findReadableRecipe / findEditableRecipe in
 * src/lib/recipes.ts) and pass its id; a photo is only ever reached through a
 * recipe that has already been checked.
 */

/** How many photos one recipe may hold. */
export const MAX_PHOTOS_PER_RECIPE = 12;

/** A photo as pages and the API see it: everything but the bytes. */
export interface RecipePhoto {
  id: string;
  width: number;
  height: number;
  contentType: string;
}

const PHOTO_COLUMNS = {
  id: recipeImages.id,
  width: recipeImages.width,
  height: recipeImages.height,
  contentType: recipeImages.contentType,
};

/** A recipe's photos, cover first. */
export function listRecipePhotos(recipeId: string): RecipePhoto[] {
  return db
    .select(PHOTO_COLUMNS)
    .from(recipeImages)
    .where(eq(recipeImages.recipeId, recipeId))
    .orderBy(asc(recipeImages.position), asc(recipeImages.createdAt))
    .all();
}

/** How many photos each of these recipes has, for the ones that have any. */
export function countRecipePhotos(recipeIds: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  if (recipeIds.length === 0) return counts;
  for (const row of db
    .select({ recipeId: recipeImages.recipeId, count: sql<number>`count(*)` })
    .from(recipeImages)
    .where(inArray(recipeImages.recipeId, recipeIds))
    .groupBy(recipeImages.recipeId)
    .all()) {
    counts.set(row.recipeId, Number(row.count));
  }
  return counts;
}

/**
 * Each recipe's cover photo id (the first by position), for the ones that have
 * a photo — what tiles, the picker and the plan grid draw a thumbnail from.
 * One query for the whole list.
 */
export function coverPhotoIds(recipeIds: string[]): Map<string, string> {
  const covers = new Map<string, string>();
  if (recipeIds.length === 0) return covers;
  const rows = db
    .select({ id: recipeImages.id, recipeId: recipeImages.recipeId })
    .from(recipeImages)
    .where(inArray(recipeImages.recipeId, [...new Set(recipeIds)]))
    .orderBy(asc(recipeImages.recipeId), asc(recipeImages.position), asc(recipeImages.createdAt))
    .all();
  for (const row of rows) if (!covers.has(row.recipeId)) covers.set(row.recipeId, row.id);
  return covers;
}

/** One photo with its bytes, if it belongs to this recipe. */
export function getRecipePhotoFile(recipeId: string, photoId: string) {
  return db
    .select({
      id: recipeImages.id,
      contentType: recipeImages.contentType,
      byteSize: recipeImages.byteSize,
      sha256: recipeImages.sha256,
      data: recipeImages.data,
    })
    .from(recipeImages)
    .where(and(eq(recipeImages.id, photoId), eq(recipeImages.recipeId, recipeId)))
    .get();
}

export type AddPhotoResult = { ok: true; photo: RecipePhoto } | { ok: false; error: string; status: number };

/**
 * Checks a photo, strips its metadata and adds it at the end of the recipe's
 * photos.
 *
 * The count is checked inside the same transaction as the insert, so two
 * uploads racing each other cannot both slip in under the limit.
 */
export function addRecipePhoto(recipeId: string, bytes: Buffer, actingUserId: string | null): AddPhotoResult {
  const inspected = inspectImage(bytes);
  if (!inspected.ok) return { ok: false, error: inspected.error, status: 400 };

  return db.transaction((tx) => {
    const current = tx
      .select({ count: sql<number>`count(*)`, last: max(recipeImages.position) })
      .from(recipeImages)
      .where(eq(recipeImages.recipeId, recipeId))
      .get();
    if (Number(current?.count ?? 0) >= MAX_PHOTOS_PER_RECIPE) {
      return {
        ok: false as const,
        error: `A recipe can have at most ${MAX_PHOTOS_PER_RECIPE} photos.`,
        status: 409,
      };
    }

    const id = randomUUID();
    tx.insert(recipeImages)
      .values({
        id,
        recipeId,
        position: (current?.last ?? -1) + 1,
        contentType: inspected.type,
        width: inspected.width,
        height: inspected.height,
        byteSize: inspected.data.length,
        sha256: createHash("sha256").update(inspected.data).digest("hex"),
        data: inspected.data,
        createdByUserId: actingUserId,
      })
      .run();

    return {
      ok: true as const,
      photo: { id, width: inspected.width, height: inspected.height, contentType: inspected.type },
    };
  });
}

/** Removes one photo. False if it was not this recipe's. */
export function deleteRecipePhoto(recipeId: string, photoId: string): boolean {
  const result = db
    .delete(recipeImages)
    .where(and(eq(recipeImages.id, photoId), eq(recipeImages.recipeId, recipeId)))
    .run();
  return result.changes > 0;
}

/**
 * Puts a recipe's photos in this order, the first becoming the cover.
 *
 * The list must name every photo the recipe has, exactly once. A partial list
 * would leave the rest with positions that collide with the new ones, and
 * "move this one to the front" is easy enough for the page to express as a
 * whole order.
 */
export function reorderRecipePhotos(recipeId: string, order: string[]): { ok: true } | { ok: false; error: string } {
  return db.transaction((tx) => {
    const ids = tx
      .select({ id: recipeImages.id })
      .from(recipeImages)
      .where(eq(recipeImages.recipeId, recipeId))
      .all()
      .map((r) => r.id);
    const wanted = new Set(order);
    if (wanted.size !== order.length || wanted.size !== ids.length || ids.some((id) => !wanted.has(id))) {
      return { ok: false as const, error: "The order must list each of this recipe's photos once." };
    }
    order.forEach((id, position) => {
      tx.update(recipeImages)
        .set({ position })
        .where(and(eq(recipeImages.id, id), eq(recipeImages.recipeId, recipeId)))
        .run();
    });
    return { ok: true as const };
  });
}

/**
 * Copies every photo of one recipe onto another, in the same order.
 *
 * One INSERT … SELECT, so the bytes never pass through JavaScript. Used when a
 * recipe is copied between the House Jar and a Secret Stash: a copy that lost
 * its photos would not be a copy.
 */
export function copyRecipePhotos(fromRecipeId: string, toRecipeId: string, actingUserId: string): void {
  const rows = db
    .select({ id: recipeImages.id })
    .from(recipeImages)
    .where(eq(recipeImages.recipeId, fromRecipeId))
    .all();
  for (const { id } of rows) {
    db.run(sql`
      INSERT INTO recipe_images
        (id, recipe_id, position, content_type, width, height, byte_size, sha256, data, created_by_user_id, created_at)
      SELECT ${randomUUID()}, ${toRecipeId}, position, content_type, width, height, byte_size, sha256, data,
             ${actingUserId}, ${Math.floor(Date.now() / 1000)}
      FROM recipe_images WHERE id = ${id}
    `);
  }
}

/** Whether this recipe has any photos. */
export function hasRecipePhotos(recipeId: string): boolean {
  return Boolean(
    db.select({ id: recipeImages.id }).from(recipeImages).where(eq(recipeImages.recipeId, recipeId)).limit(1).get()
  );
}

/** Bytes for a whole set of recipes, for the export. Cover first within each. */
export function photoFilesForRecipes(recipeIds: string[]): Map<string, { contentType: string; data: Buffer }[]> {
  const byRecipe = new Map<string, { contentType: string; data: Buffer }[]>();
  if (recipeIds.length === 0) return byRecipe;
  for (const row of db
    .select({ recipeId: recipeImages.recipeId, contentType: recipeImages.contentType, data: recipeImages.data })
    .from(recipeImages)
    .where(inArray(recipeImages.recipeId, recipeIds))
    .orderBy(asc(recipeImages.recipeId), asc(recipeImages.position), asc(recipeImages.createdAt))
    .all()) {
    const list = byRecipe.get(row.recipeId) ?? [];
    list.push({ contentType: row.contentType, data: row.data });
    byRecipe.set(row.recipeId, list);
  }
  return byRecipe;
}
