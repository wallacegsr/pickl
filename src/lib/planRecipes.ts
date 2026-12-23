import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { parseRecipeMealTypes, recipeTags, recipes, tags, type MealType } from "@/db/schema";
import { favoriteRecipeIds } from "@/lib/favorites";
import { mealMask, type TagMealCounts } from "@/lib/mealMask";
import { byName, compareNames } from "@/lib/nameOrder";
import type { SessionUser } from "@/lib/permissions";
import { lastPlannedByRecipe, MEAL_TYPE_LIST, plannableRecipes } from "@/lib/plan";
import type { PlanContext } from "@/lib/planContext";
import { coverPhotoIds } from "@/lib/recipeImages";
import { getTagsForRecipes } from "@/lib/tags";

/**
 * What the Plan page knows about recipes, in the two sizes it needs.
 *
 * The page itself draws a week: a name per meal, and the next meal's tags and
 * ingredients. Only the slot picker needs every recipe, so it asks for them
 * when it opens (GET /api/plan/recipes). They used to come with the page, and
 * so were sent again after every change to the plan: most of a megabyte each
 * time for a household with a few thousand recipes.
 */

/** One row in the slot picker. */
export interface RecipeOption {
  id: string;
  name: string;
  tags: string[];
  /** Stored comma-separated meal types, so a search for "dessert" finds them. */
  mealType: string;
  /** The viewer's own star. */
  isFavorite: boolean;
  /** Last date this recipe was planned on a calendar the viewer can see. */
  lastPlanned: string | null;
  /** Prep + cook, when either is recorded. */
  totalMinutes: number | null;
  /** Which meals' pools this recipe is in — the picker for a lunch slot offers the lunch pool. */
  pools: MealType[];
  /** First photo, for the picker's thumbnail. */
  coverPhotoId: string | null;
}

/** The parts of a planned recipe the "Next meal" widget shows. */
export interface PlannedRecipeDetail {
  tags: string[];
  ingredients: string;
}

/** The meals a recipe can be planned for. "any" is all of them; a dessert with no meal of its own is none. */
export function mealsFor(mealType: string): MealType[] {
  const types = parseRecipeMealTypes(mealType);
  return types.includes("any") ? [...MEAL_TYPE_LIST] : MEAL_TYPE_LIST.filter((meal) => types.includes(meal));
}

/** Every recipe this calendar's slots can hold, by name, for the slot picker. */
export function pickerRecipes(user: SessionUser, context: PlanContext): RecipeOption[] {
  const { householdId, scope, userId } = context;
  const rows = db
    .select({
      id: recipes.id,
      name: recipes.name,
      mealType: recipes.mealType,
      prepTimeMinutes: recipes.prepTimeMinutes,
      cookTimeMinutes: recipes.cookTimeMinutes,
    })
    .from(recipes)
    .where(plannableRecipes(householdId, scope, userId))
    .all()
    .map((r) => ({ ...r, pools: mealsFor(r.mealType) }))
    .filter((r) => r.pools.length > 0)
    .sort(byName);

  const ids = rows.map((r) => r.id);
  const tagNames = getTagsForRecipes(householdId, ids);
  const covers = coverPhotoIds(ids);
  const favorites = favoriteRecipeIds(user, householdId);
  const lastPlanned = lastPlannedByRecipe(householdId, scope, userId);

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    tags: tagNames.get(r.id) ?? [],
    mealType: r.mealType,
    isFavorite: favorites.has(r.id),
    lastPlanned: lastPlanned.get(r.id) ?? null,
    totalMinutes:
      r.prepTimeMinutes == null && r.cookTimeMinutes == null
        ? null
        : (r.prepTimeMinutes ?? 0) + (r.cookTimeMinutes ?? 0),
    pools: r.pools,
    coverPhotoId: covers.get(r.id) ?? null,
  }));
}

/**
 * Tags and ingredients for the recipes named, leaving out any this calendar
 * can no longer plan (one gone private since, say): the plan still has its
 * name, and that is all this viewer should get.
 */
export function plannedRecipeDetails(
  context: PlanContext,
  recipeIds: string[]
): Record<string, PlannedRecipeDetail> {
  const ids = [...new Set(recipeIds)];
  if (ids.length === 0) return {};
  const { householdId, scope, userId } = context;
  const rows = db
    .select({ id: recipes.id, ingredients: recipes.ingredients })
    .from(recipes)
    .where(and(plannableRecipes(householdId, scope, userId), inArray(recipes.id, ids)))
    .all();
  const tagNames = getTagsForRecipes(householdId, rows.map((r) => r.id));
  return Object.fromEntries(
    rows.map((r) => [r.id, { tags: tagNames.get(r.id) ?? [], ingredients: r.ingredients }])
  );
}

/**
 * The tags on recipes this calendar can plan, with how many recipes each has
 * per combination of meals: what the shake's tag filter offers. Counted by
 * the database, so no recipe is read to do it.
 */
export function tagMealCounts(context: PlanContext): TagMealCounts[] {
  const { householdId, scope, userId } = context;
  const rows = db
    .select({ key: tags.nameKey, name: tags.name, mealType: recipes.mealType, count: sql<number>`count(*)` })
    .from(recipeTags)
    .innerJoin(tags, eq(tags.id, recipeTags.tagId))
    .innerJoin(recipes, eq(recipes.id, recipeTags.recipeId))
    .where(and(eq(tags.householdId, householdId), plannableRecipes(householdId, scope, userId)))
    .groupBy(tags.id, recipes.mealType)
    .all();

  const byKey = new Map<string, TagMealCounts>();
  for (const row of rows) {
    const mask = mealMask(mealsFor(row.mealType));
    if (mask === 0) continue;
    const tag = byKey.get(row.key) ?? { name: row.name, byMask: {} };
    tag.byMask[mask] = (tag.byMask[mask] ?? 0) + Number(row.count);
    byKey.set(row.key, tag);
  }
  return [...byKey.values()].sort((a, b) => compareNames(a.name, b.name));
}
