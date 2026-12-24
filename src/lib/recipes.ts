import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { recipes, type Recipe } from "@/db/schema";
import { attachTagsToRecipe, parseTagInput, setRecipeTags } from "@/lib/tags";
import { tagKey } from "@/lib/tagNames";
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
 * Which of these source URLs this user can already see a recipe from, with
 * the names of the recipes from each (as tagKey folds them).
 *
 * `sourceUrl` is the only field that identifies a recipe rather than merely
 * describing it, which is why duplicate detection starts from it. Matching on
 * name alone would refuse the second "Chicken Soup" a household is perfectly
 * entitled to have.
 *
 * Someone else's private copy doesn't count. It used to, which was harmless
 * for a scraper's file, but two people bringing in their own collections have
 * many recipes in common, and the second was told theirs were "already in the
 * jar" when neither they nor the household could find them there.
 */
export function existingSourceUrls(householdId: string, userId: string, urls: string[]): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const wanted = [...new Set(urls.filter(Boolean))];
  if (wanted.length === 0) return found;

  for (const { sourceUrl, name } of db
    .select({ sourceUrl: recipes.sourceUrl, name: recipes.name })
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        inArray(recipes.sourceUrl, wanted),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, userId))
      )
    )
    .all()) {
    if (!sourceUrl) continue;
    const names = found.get(sourceUrl) ?? new Set<string>();
    found.set(sourceUrl, names.add(tagKey(name)));
  }
  return found;
}

/**
 * The recipe this user can already see that says the same as this one: the
 * same name, and the same ingredients or the same method. For a recipe that
 * came from no web page, so has no address to be recognised by. Either will
 * do, so correcting one of them doesn't make it look like a new recipe.
 */
export function findSameRecipe(
  householdId: string,
  userId: string,
  data: Pick<RecipeInput, "name" | "ingredients" | "instructions">
): Recipe | undefined {
  const squash = (text: string) => text.replace(/\s+/g, " ").trim();
  const ingredients = squash(data.ingredients);
  const method = squash(data.instructions);
  return db
    .select()
    .from(recipes)
    .where(
      and(
        eq(recipes.householdId, householdId),
        eq(recipes.name, data.name),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, userId))
      )
    )
    .orderBy(recipes.createdAt)
    .all()
    .find((r) => {
      const sameIngredients = squash(r.ingredients) === ingredients;
      const sameMethod = squash(r.instructions) === method;
      return (sameIngredients && sameMethod) || (sameIngredients && ingredients !== "") || (sameMethod && method !== "");
    });
}

/**
 * Whether the household already has a recipe from any of these source URLs,
 * and, if this user can read one of them, which — for link import's "you
 * already have this one" warning.
 *
 * `exists` counts any recipe in the household, whoever's stash it is in,
 * since this is a warning and stops nothing; but only a recipe the user may
 * read is ever named or linked, so it never reveals what is in someone else's
 * Secret Stash beyond the fact the household has it.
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
