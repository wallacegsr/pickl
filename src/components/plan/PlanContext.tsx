"use client";

import { createContext, useContext } from "react";
import type { MealType, Scope } from "@/db/schema";
import type { PlanDayData, PlannedRecipeData } from "@/components/PlanView";
import type { PlannedRecipeDetail } from "@/lib/planRecipes";
import type { ShoppingListDayData } from "@/lib/shoppingChanges";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * One of the viewer's own external calendar events, as returned by
 * /api/calendar/overlay. Held in component state for the life of the page
 * and never sent anywhere — see src/lib/calendar/read.ts for why this shape
 * carries a title and times and nothing else.
 */
export interface ExternalEventView {
  id: string;
  summary: string;
  date: string;
  start: string | null;
  end: string | null;
  allDay: boolean;
  multiDay: boolean;
  location: string | null;
  description: string | null;
  link: string | null;
}

export interface OverlayResponse {
  status: string;
  events: ExternalEventView[];
  message: string | null;
}

/**
 * Everything the dashboard widgets need, in one place.
 *
 * The widgets are the old single-page /plan view cut into pieces, and the
 * pieces were never independent: shaking the jar updates the grid *and* the
 * shopping list, and the grid and the calendar widget draw the same fetched
 * events. Splitting them into components that each fetched their own copy
 * would have quietly broken two guarantees at once — the shopping list would
 * stop tracking a shake, and the calendar would be fetched twice per view.
 *
 * So the state stays in exactly one owner (PlanView), which is also the only
 * component that talks to /api/plan, and the widgets are presentational
 * consumers of this context. A widget being removed from the board therefore
 * changes nothing about how the data is loaded — which is what makes
 * "removing a widget is a view change, not a delete" true at the code level
 * and not just in the copy.
 */
export interface PlanContextValue {
  // --- Identity of what is on screen ---
  /** The Sunday of the week on screen, which may not be this week (see src/lib/planLinks.ts). */
  week: string;
  scope: Scope;
  requestedUserId: string;
  today: string;
  isEditable: boolean;

  // --- The plan itself ---
  days: PlanDayData[];
  /**
   * Tags and ingredients of this week's recipes, by id. A recipe this
   * calendar can no longer plan (gone private since) has no entry.
   */
  plannedRecipes: Record<string, PlannedRecipeDetail>;
  /** What the viewer reads amounts in, whoever's plan it is. */
  units: UnitSystem;
  /**
   * Starts fetching the slot picker's recipes, if they aren't here yet. The
   * grid calls it when a pointer or the keyboard reaches it.
   */
  warmPicker: () => void;
  openSlotEditor: (day: PlanDayData, mealType: MealType) => void;

  // --- Shake controls ---
  selectedMeals: MealType[];
  toggleMeal: (mealType: MealType) => void;
  includeDessert: boolean;
  setIncludeDessert: (value: boolean) => void;
  overwriteWeek: boolean;
  setOverwriteWeek: (value: boolean) => void;
  /** Tags a pick must carry; empty means no tag filter. */
  spinTags: string[];
  setSpinTags: (value: string[]) => void;
  /** With two or more tags: every one ("all") or at least one ("any"). */
  spinTagMatch: "all" | "any";
  setSpinTagMatch: (value: "all" | "any") => void;
  /** Only the viewer's own starred recipes. */
  spinFavoritesOnly: boolean;
  setSpinFavoritesOnly: (value: boolean) => void;
  /** Tags on recipes the jar could pick for the ticked meals, with counts. */
  spinTagOptions: { name: string; count: number }[];
  crunchingToday: boolean;
  shakingWeek: boolean;
  onCrunchToday: () => void;
  onShakeWeek: () => void;

  // --- Shopping list ---
  /**
   * Passed straight through from the server component, by reference. The
   * shopping list widget keys its re-sync effect off this array's identity,
   * which is how it stays live after a shake without a page reload: a shake
   * ends in router.refresh(), the server component rebuilds the list, and a
   * new array arrives here. Do not map, copy or memoize it on the way past —
   * a fresh array on every render would re-sync constantly, and a stable one
   * would never re-sync at all.
   */
  shoppingListDays: ShoppingListDayData[];

  // --- Calendar overlay ---
  /** The viewer's opt-in, as read from their own row on the server. */
  overlayEnabled: boolean;
  /** Whether an overlay is shown for *this* view (opt-in + whose plan it is). */
  overlayApplies: boolean;
  /** null until the post-paint fetch resolves. Never blocks the grid. */
  overlay: OverlayResponse | null;
  overlayByDate: Map<string, ExternalEventView[]>;
  expandedOverlayDates: string[];
  expandOverlayDate: (date: string) => void;
  collapseOverlayDate: (date: string) => void;

  // --- Moving meals, ratings, week tools ---
  /**
   * Moves one recipe, or a slot's note, to another slot (today onwards). Used
   * by drag-and-drop on the grid; resolves true when it moved. PlanView owns
   * the request and refreshes the grid and shopping list afterwards.
   */
  moveEntry: (entryId: string, toDate: string, toMealType: MealType) => Promise<boolean>;
  /** A move is in flight. */
  moving: boolean;
  /** Opens "How was it?" for a meal from today or before. */
  openRating: (day: PlanDayData, planned: PlannedRecipeData) => void;
  /** Refetches the week and rebuilds the shopping list, as after any edit. */
  refreshPlan: () => Promise<void>;
  /** Shows a short message over the page: what copy-week or a template placed, say. */
  showMessage: (kind: "success" | "info" | "error", text: string) => void;
}

const PlanContext = createContext<PlanContextValue | null>(null);

export const PlanContextProvider = PlanContext.Provider;

export function usePlanContext(): PlanContextValue {
  const value = useContext(PlanContext);
  if (!value) {
    throw new Error("usePlanContext must be used inside PlanView");
  }
  return value;
}
