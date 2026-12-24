import type { MealType, Scope } from "@/db/schema";
import { weekStartOf } from "@/lib/dates";
import type { StapleLike } from "@/lib/pantryStapleMatch";

/**
 * What a shopping list is made of in the browser, and the changes people make
 * to one. Pure and client-safe.
 *
 * Every tick, add and remove is a ShoppingChange, whether there is a signal
 * or not: the browser lays it over the list at once and sends it when it can
 * (src/lib/shoppingOutbox.ts), and the server applies it
 * (applyShoppingChanges in src/lib/shoppingList.ts). So each has to mean the
 * same thing sent late, or sent twice.
 */

export interface ShoppingListIngredientData {
  ingredientText: string;
  onHand: boolean;
}

export interface ShoppingListMealData {
  mealType: MealType;
  recipeId: string;
  recipeName: string;
  ingredients: ShoppingListIngredientData[];
}

export interface ShoppingListDayData {
  date: string;
  dayOfWeek: string;
  meals: ShoppingListMealData[];
}

/** Something added to a week's list by hand — or by Home Assistant. */
export interface ShoppingExtraData {
  id: string;
  text: string;
  onHand: boolean;
  /** The Sunday of the week it was added to. */
  week: string;
}

/** Everything the panel draws a list from. */
export interface ShoppingListData {
  days: ShoppingListDayData[];
  extras: ShoppingExtraData[];
  /** Household-wide, like the corrections: foodKey → aisle id. */
  staples: StapleLike[];
  aisleCorrections: Record<string, string>;
}

/** Whose list: the household's, or one person's own. `userId` is "" for the household's. */
export interface ListOwner {
  scope: Scope;
  userId: string;
}

export function sameOwner(a: ListOwner, b: ListOwner): boolean {
  return a.scope === b.scope && a.userId === b.userId;
}

export type ShoppingChange =
  /** One recipe's line, identified by its slot and its recipe: see applyChanges. */
  | { kind: "line"; date: string; mealType: MealType; recipeId: string; ingredientText: string; onHand: boolean }
  /** A tick on something added by hand. */
  | { kind: "extra"; id: string; onHand: boolean }
  /** The browser picks the id, so sending it again can't add it twice. */
  | { kind: "add"; id: string; week: string; text: string }
  | { kind: "remove"; id: string };

/** What the server says became of a change. */
export type ChangeResult =
  | { status: "saved" }
  /** Someone changed the same thing after this was done, so theirs stands. */
  | { status: "later" }
  /** The item or the recipe isn't there any more; nothing left to change. */
  | { status: "gone" }
  | { status: "refused"; error: string };

/** The longest thing that can be added by hand. */
export const MAX_EXTRA_LENGTH = 200;

/** Well over a real week's list (21 meals of a long recipe), and short of holding the database. */
export const MAX_CHANGES_PER_REQUEST = 500;

function lineKey(date: string, mealType: string, recipeId: string, ingredientText: string): string {
  return `${date}|${mealType}|${recipeId}|${ingredientText}`;
}

/** Whether `next` leaves nothing of `earlier` worth sending. */
export function overrides(next: ShoppingChange, earlier: ShoppingChange): boolean {
  if (next.kind === "line") {
    return (
      earlier.kind === "line" &&
      lineKey(next.date, next.mealType, next.recipeId, next.ingredientText) ===
        lineKey(earlier.date, earlier.mealType, earlier.recipeId, earlier.ingredientText)
    );
  }
  if (earlier.kind === "line" || earlier.id !== next.id) return false;
  return next.kind === "remove" || next.kind === earlier.kind;
}

/**
 * The list with these changes made to it, in order.
 *
 * The recipe is part of a line's identity, not decoration: a dinner can hold
 * a main and a dessert, and two recipes sharing an ingredient would otherwise
 * tick each other off — on screen here, and in the database, which keys the
 * row the same way.
 */
export function applyChanges(data: ShoppingListData, changes: readonly ShoppingChange[]): ShoppingListData {
  if (changes.length === 0) return data;
  const lines = new Map<string, boolean>();
  let extras = data.extras;
  for (const change of changes) {
    switch (change.kind) {
      case "line":
        lines.set(lineKey(change.date, change.mealType, change.recipeId, change.ingredientText), change.onHand);
        break;
      case "extra":
        extras = extras.map((x) => (x.id === change.id ? { ...x, onHand: change.onHand } : x));
        break;
      case "add":
        if (!extras.some((x) => x.id === change.id)) {
          extras = [...extras, { id: change.id, text: change.text, onHand: false, week: weekStartOf(change.week) }];
        }
        break;
      case "remove":
        extras = extras.filter((x) => x.id !== change.id);
        break;
    }
  }
  const days =
    lines.size === 0
      ? data.days
      : data.days.map((day) => ({
          ...day,
          meals: day.meals.map((meal) => ({
            ...meal,
            ingredients: meal.ingredients.map((ing) => {
              const onHand = lines.get(lineKey(day.date, meal.mealType, meal.recipeId, ing.ingredientText));
              return onHand === undefined || onHand === ing.onHand ? ing : { ...ing, onHand };
            }),
          })),
        }));
  return { ...data, days, extras };
}
