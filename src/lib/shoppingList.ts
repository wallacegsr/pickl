import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { recipes, shoppingListStatus, type MealType, type Scope } from "@/db/schema";
import { getDaysBetween } from "@/lib/dates";
import { getPlanDays, MEAL_TYPE_LIST, ownerKey } from "@/lib/plan";
import { isIngredientHeading, splitIngredients } from "@/lib/ingredients";
import { aisleCorrections } from "@/lib/aisleCorrections";
import { listStaples, type PantryStapleView } from "@/lib/pantryStaples";
import type { PlanContext } from "@/lib/planContext";
import { ensureRecurringThrough } from "@/lib/recurring";
import { weekRange, type DateRange } from "@/lib/shoppingDates";
import type { ChangeResult, ShoppingChange } from "@/lib/shoppingChanges";
import { addExtra, deleteExtra, extraSince, setExtraOnHand } from "@/lib/shoppingExtras";

export interface IngredientLine {
  ingredientText: string;
  onHand: boolean;
}

export interface ShoppingListMeal {
  mealType: MealType;
  recipeId: string;
  recipeName: string;
  ingredients: IngredientLine[];
}

export interface ShoppingListDay {
  date: string;
  dayOfWeek: string;
  meals: ShoppingListMeal[];
}

// Lives in src/lib/ingredients.ts so client components can import it without
// dragging this module's database handle into the browser bundle. Re-exported
// here so existing callers keep working.
export { splitIngredients } from "@/lib/ingredients";

/**
 * Key for one ingredient line: a specific ingredient, of a specific recipe, in
 * one slot on one day. `null` for the recipe reproduces the pre-multi-recipe
 * key so rows written before that column existed still resolve.
 */
export function onHandKey(
  date: string,
  mealType: string,
  recipeId: string | null,
  ingredientText: string
) {
  return `${date}|${mealType}|${recipeId ?? ""}|${ingredientText}`;
}

/**
 * Loads the on-hand status map for a given calendar (scope + owner) across
 * the given dates, keyed by `onHandKey`.
 */
export function getOnHandMap(
  householdId: string,
  scope: Scope,
  userId: string,
  dates: string[]
): Map<string, boolean> {
  const owner = ownerKey(scope, userId);
  const map = new Map<string, boolean>();
  if (dates.length === 0) return map;

  const rows = db
    .select()
    .from(shoppingListStatus)
    .where(
      and(
        eq(shoppingListStatus.householdId, householdId),
        eq(shoppingListStatus.scope, scope),
        eq(shoppingListStatus.userId, owner),
        inArray(shoppingListStatus.date, dates)
      )
    )
    .all();

  for (const row of rows) {
    // The recipe is part of the key now. Without it, two recipes in one slot
    // that share an ingredient collided on a single entry, so ticking onions
    // off for the main also ticked it off for the dessert.
    //
    // Rows written before recipeId existed have a null one; they keep their
    // old key shape and go on behaving as they did.
    map.set(onHandKey(row.date, row.mealType, row.recipeId, row.ingredientText), row.onHand);
  }
  return map;
}

/** The shopping list for the whole week `referenceDate` is in. */
export function buildShoppingListWeek(
  householdId: string,
  referenceDate: string,
  scope: Scope,
  userId: string
): ShoppingListDay[] {
  return buildShoppingList(householdId, weekRange(referenceDate), scope, userId);
}

/**
 * Builds a calendar's shopping list for a run of days: one entry per day
 * that has at least one planned meal, each with a sub-list per planned meal
 * (unplanned slots are simply omitted), with each ingredient line's on-hand
 * status attached.
 */
export function buildShoppingList(
  householdId: string,
  range: DateRange,
  scope: Scope,
  userId: string
): ShoppingListDay[] {
  // As the plan does: a list for weeks ahead has the repeating meals in it,
  // whether or not anyone has looked at those weeks yet.
  ensureRecurringThrough(householdId, range.to);
  const plan = getPlanDays(householdId, getDaysBetween(range.from, range.to), scope, userId);
  const dates = plan.map((d) => d.date);
  const onHandMap = getOnHandMap(householdId, scope, userId, dates);

  const days: ShoppingListDay[] = [];
  for (const day of plan) {
    const meals: ShoppingListMeal[] = [];
    for (const mealType of MEAL_TYPE_LIST) {
      const slot = day.meals[mealType];
      // One shopping-list block per recipe, so a two-recipe dinner lists both
      // under the same meal rather than merging their ingredients.
      for (const { recipe } of slot.recipes) {
        const lines = splitIngredients(recipe.ingredients).filter((line) => !isIngredientHeading(line));
        const ingredients = lines.map((ingredientText) => ({
          ingredientText,
          onHand:
            onHandMap.get(onHandKey(day.date, mealType, recipe.id, ingredientText)) ??
            // Falls back to the pre-multi-recipe key, so ingredients ticked
            // off before this change do not all come back unticked.
            onHandMap.get(onHandKey(day.date, mealType, null, ingredientText)) ??
            false,
        }));
        meals.push({
          mealType,
          recipeId: recipe.id,
          recipeName: recipe.name,
          ingredients,
        });
      }
    }
    if (meals.length > 0) {
      days.push({ date: day.date, dayOfWeek: day.dayOfWeek, meals });
    }
  }
  return days;
}

export interface SetOnHandInput {
  householdId: string;
  scope: Scope;
  userId: string; // owner of the calendar (private) — ignored for shared
  date: string;
  mealType: MealType;
  /** Which recipe in the slot this line belongs to. */
  recipeId: string;
  ingredientText: string;
  onHand: boolean;
  actingUserId: string;
  /** When it was ticked, if that was before now. */
  at?: Date;
}

/**
 * The single write path for shopping_list_status: upserts by (scope, userId,
 * date, mealType, recipeId, ingredientText).
 *
 * The last change made wins, which with a phone that had no signal is not
 * always the last to arrive. So a row keeps when it was ticked rather than
 * when that was heard, and a tick older than the row's leaves it alone.
 * Returns whether it was written.
 */
export function setOnHand(input: SetOnHandInput): boolean {
  const at = input.at ?? new Date();
  const owner = ownerKey(input.scope, input.userId);

  const existing = db
    .select()
    .from(shoppingListStatus)
    .where(
      and(
        eq(shoppingListStatus.householdId, input.householdId),
        eq(shoppingListStatus.scope, input.scope),
        eq(shoppingListStatus.userId, owner),
        eq(shoppingListStatus.date, input.date),
        eq(shoppingListStatus.mealType, input.mealType),
        eq(shoppingListStatus.recipeId, input.recipeId),
        eq(shoppingListStatus.ingredientText, input.ingredientText)
      )
    )
    .get();

  if (existing) {
    if (existing.updatedAt > at) return false;
    db.update(shoppingListStatus)
      .set({
        onHand: input.onHand,
        updatedAt: at,
        updatedByUserId: input.actingUserId,
      })
      .where(eq(shoppingListStatus.id, existing.id))
      .run();
  } else {
    db.insert(shoppingListStatus)
      .values({
        id: randomUUID(),
        householdId: input.householdId,
        scope: input.scope,
        userId: owner,
        date: input.date,
        mealType: input.mealType,
        recipeId: input.recipeId,
        ingredientText: input.ingredientText,
        onHand: input.onHand,
        updatedAt: at,
        updatedByUserId: input.actingUserId,
      })
      .run();
  }

  return true;
}

/** A change as it reaches the server, with how long ago the person made it. */
export type TimedShoppingChange = ShoppingChange & { ageMs: number };

/**
 * Makes changes to one calendar's list, oldest first, and says what became of
 * each. The only way the browser changes a list.
 *
 * A change can be hours old, from a phone that had no signal, and can arrive
 * twice, when the answer to the first was lost. So each is safe to repeat, and
 * gives way to anything done to the same item since. The age is the
 * browser's own arithmetic between two readings of its own clock, so a phone
 * set to the wrong time still gets it right.
 *
 * One transaction, so ticking "3 onions" on the Combined view, which is two
 * recipes' lines and maybe something added by hand, never ends half saved. A
 * change that can't be made is answered rather than thrown, so one bad one
 * doesn't take an afternoon's others with it.
 */
export function applyShoppingChanges(
  context: PlanContext,
  changes: readonly TimedShoppingChange[],
  actingUserId: string,
  now: Date = new Date()
): ChangeResult[] {
  const known = new Map<string, boolean>();
  const recipeExists = (id: string) => {
    let exists = known.get(id);
    if (exists === undefined) {
      exists = Boolean(
        db
          .select({ id: recipes.id })
          .from(recipes)
          .where(and(eq(recipes.id, id), eq(recipes.householdId, context.householdId)))
          .get()
      );
      known.set(id, exists);
    }
    return exists;
  };

  const apply = (change: TimedShoppingChange): ChangeResult => {
    const at = new Date(now.getTime() - change.ageMs);
    if (change.kind === "line") {
      if (!recipeExists(change.recipeId)) return { status: "gone" };
      const { date, mealType, recipeId, ingredientText, onHand } = change;
      const written = setOnHand({ ...context, date, mealType, recipeId, ingredientText, onHand, actingUserId, at });
      return { status: written ? "saved" : "later" };
    }
    if (change.kind === "add") {
      const added = addExtra(context, change.week, change.text, actingUserId, { id: change.id, at });
      return added.ok ? { status: "saved" } : { status: "refused", error: added.error };
    }
    const since = extraSince(context, change.id, at);
    if (since !== "same") return { status: since };
    if (change.kind === "remove") deleteExtra(context, change.id);
    else setExtraOnHand(context, change.id, change.onHand, at);
    return { status: "saved" };
  };

  return db.transaction(() => changes.map(apply));
}

/**
 * What the browser needs besides the lines to combine and sort them itself:
 * the household's staples and its aisle corrections. Both are household-wide,
 * so they come with every calendar's list, private ones included.
 */
export function shoppingListSupport(householdId: string): {
  staples: PantryStapleView[];
  aisleCorrections: Record<string, string>;
} {
  return { staples: listStaples(householdId), aisleCorrections: aisleCorrections(householdId) };
}
