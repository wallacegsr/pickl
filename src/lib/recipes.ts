import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { recipes, type Recipe } from "@/db/schema";
import { attachTagsToRecipe, parseTagInput, setRecipeTags } from "@/lib/tags";
import type { recipeSchema } from "@/lib/validators";
import { canEditRecipe, type SessionUser } from "@/lib/permissions";
import type { z } from "zod";

/**
 * The one place a recipe row is written.
 *
 * Extracted from POST /api/recipes when import arrived, rather than letting
 * the importer grow an insert of its own. Two write paths for the same table
 * is how "dessert" ended up storable by the form and rejected by the API, and
 * how tags could be created without going through household-aware matching.
 */

export type RecipeInput = z.infer<typeof recipeSchema>;

export interface CreateRecipeOptions {
  householdId: string;
  actingUserId: string;
  data: RecipeInput;
}

export function createRecipe({ householdId, actingUserId, data }: CreateRecipeOptions) {
  const id = randomUUID();

  db.insert(recipes)
    .values({
      id,
      householdId,
      name: data.name,
      ingredients: data.ingredients,
      instructions: data.instructions,
      prepTimeMinutes: data.prepTimeMinutes ?? null,
      cookTimeMinutes: data.cookTimeMinutes ?? null,
      servings: data.servings ?? null,
      caloriesPerServing: data.caloriesPerServing ?? null,
      proteinGrams: data.proteinGrams ?? null,
      carbsGrams: data.carbsGrams ?? null,
      fatGrams: data.fatGrams ?? null,
      sourceUrl: data.sourceUrl || null,
      notes: data.notes || null,
      visibility: data.visibility,
      // A shared recipe belongs to the household rather than to whoever typed
      // it, which is what lets an admin edit it later.
      ownerUserId: data.visibility === "private" ? actingUserId : null,
      mealType: data.mealType.join(","),
      createdByUserId: actingUserId,
    })
    .run();

  setRecipeTags(householdId, id, parseTagInput(data.tags ?? ""), actingUserId);

  const created = db
    .select()
    .from(recipes)
    .where(and(eq(recipes.id, id), eq(recipes.householdId, householdId)))
    .get();

  return created ? attachTagsToRecipe(householdId, created) : null;
}

/**
 * Every recipe in the household this user can read: the shared pool plus
 * their own private ones.
 *
 * The same rule as the recipe list and the export, in one function so the
 * three cannot disagree about what "visible" means.
 */
export function listVisibleRecipes(householdId: string, userId: string): Recipe[] {
  return db
    .select()
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, userId))
      )
    )
    .orderBy(desc(recipes.createdAt))
    .all();
}

/**
 * One recipe this user may read: in their household, and shared or their own.
 *
 * The household and the visibility rule are both in the WHERE clause, so an
 * id from another household, or another member's private recipe, simply does
 * not resolve. Callers answer that with a 404 either way, which keeps a
 * private recipe's existence private.
 */
export function findReadableRecipe(householdId: string, userId: string, id: string): Recipe | undefined {
  return db
    .select()
    .from(recipes)
    .where(
      and(
        eq(recipes.id, id),
        eq(recipes.householdId, householdId),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, userId))
      )
    )
    .get();
}

/**
 * One recipe this user may change, or why not.
 *
 * "not_found" for anything they cannot even read, "forbidden" for a House Jar
 * recipe they can read but are not an admin for: the same split the recipe
 * routes make, so a 403 never confirms that someone else's private recipe
 * exists.
 */
export function findEditableRecipe(
  user: SessionUser,
  householdId: string,
  id: string
): { ok: true; recipe: Recipe } | { ok: false; status: 403 | 404; error: string } {
  const recipe = findReadableRecipe(householdId, user.id, id);
  if (!recipe) return { ok: false, status: 404, error: "Not found" };
  if (!canEditRecipe(user, recipe)) return { ok: false, status: 403, error: "Forbidden" };
  return { ok: true, recipe };
}

/**
 * Which of these source URLs the household already has, as a set.
 *
 * `sourceUrl` is the only field that identifies a recipe rather than merely
 * describing it, which is why duplicate detection uses it and nothing else.
 * Matching on name would refuse the second "Chicken Soup" a household is
 * perfectly entitled to have.
 *
 * Unscoped by visibility on purpose: the question is whether the household
 * already holds this recipe, and a private copy someone else owns still
 * counts — otherwise an import creates a duplicate its owner cannot see.
 */
export function existingSourceUrls(
  householdId: string,
  urls: string[]
): Set<string> {
  const wanted = urls.filter(Boolean);
  if (wanted.length === 0) return new Set();

  const rows = db
    .select({ sourceUrl: recipes.sourceUrl })
    .from(recipes)
    .where(and(eq(recipes.householdId, householdId), inArray(recipes.sourceUrl, wanted)))
    .all();

  return new Set(rows.map((r) => r.sourceUrl).filter((u): u is string => Boolean(u)));
}

/**
 * Whether the household already has a recipe from any of these source URLs,
 * and, if this user can read one of them, which — for link import's "you
 * already have this one" warning.
 *
 * `exists` follows existingSourceUrls (any recipe in the household counts,
 * whoever's stash it is in), but only a recipe the user may read is ever
 * named or linked, so the warning never reveals what is in someone else's
 * Secret Stash beyond the fact the household has it — which the file
 * importer's "already in the jar" already says.
 */
export function findSourceUrlDuplicate(
  householdId: string,
  userId: string,
  urls: string[]
): { exists: boolean; recipe: { id: string; name: string } | null } {
  const wanted = [...new Set(urls.filter(Boolean))];
  if (wanted.length === 0) return { exists: false, recipe: null };

  const rows = db
    .select({
      id: recipes.id,
      name: recipes.name,
      visibility: recipes.visibility,
      ownerUserId: recipes.ownerUserId,
    })
    .from(recipes)
    .where(and(eq(recipes.householdId, householdId), inArray(recipes.sourceUrl, wanted)))
    .orderBy(recipes.createdAt)
    .all();

  const readable = rows.find((r) => r.visibility === "shared" || r.ownerUserId === userId);
  return {
    exists: rows.length > 0,
    recipe: readable ? { id: readable.id, name: readable.name } : null,
  };
}
