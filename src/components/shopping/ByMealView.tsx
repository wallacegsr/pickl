"use client";

import { Form, Table } from "react-bootstrap";
import type { MealType } from "@/db/schema";
import type { StapleLike } from "@/lib/pantryStapleMatch";
import type { DayInput } from "@/lib/shoppingCombine";
import ShoppingItemMenu from "./ShoppingItemMenu";

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/**
 * The By meal shopping list: day → meal → recipe, each line ticked on its own.
 * Unchanged from before the Combined view, except that lines a pantry staple
 * covers are not listed here — they wait in the cupboard group below.
 */
export default function ByMealView({
  days,
  showDayHeadings,
  stapleOf,
  onToggle,
  onAlwaysHave,
}: {
  days: DayInput[];
  showDayHeadings: boolean;
  stapleOf: (text: string) => StapleLike | null;
  onToggle: (date: string, mealType: MealType, recipeId: string, ingredientText: string, onHand: boolean) => void;
  /** Absent when staples can't be added from here. */
  onAlwaysHave?: (ingredientText: string) => void;
}) {
  return (
    <>
      {days.map((day) => (
        <div key={day.date} className="mb-4">
          {showDayHeadings && (
            <h6 className="border-bottom pb-1 mb-2">
              {day.dayOfWeek} <span className="text-muted small">({day.date})</span>
            </h6>
          )}
          {day.meals.map((meal) => {
            const toBuy = meal.ingredients.filter((ing) => !stapleOf(ing.ingredientText));
            return (
              // Keyed by recipe too: a slot can hold two, and keying on the meal
              // alone gave React duplicate keys for the same dinner.
              <div key={`${day.date}-${meal.mealType}-${meal.recipeId}`} className="mb-3">
                <div className="fw-semibold mb-1">
                  {MEAL_LABELS[meal.mealType]} — {meal.recipeName}
                </div>
                {/* Ingredients are optional on a recipe, so a planned meal can have
                    none. Say so rather than rendering an empty bordered table. */}
                {meal.ingredients.length === 0 ? (
                  <p className="text-body-secondary small fst-italic mb-0">
                    No ingredients listed for this one.
                  </p>
                ) : toBuy.length === 0 ? (
                  <p className="text-body-secondary small fst-italic mb-0">
                    Everything for this one is already in the cupboard.
                  </p>
                ) : (
                  <div className="table-responsive">
                    <Table size="sm" bordered className="mb-0 align-middle">
                      <tbody>
                        {toBuy.map((ing) => (
                          <tr key={ing.ingredientText}>
                            <td style={{ width: 32 }}>
                              <Form.Check
                                type="checkbox"
                                checked={ing.onHand}
                                onChange={(e) =>
                                  onToggle(day.date, meal.mealType, meal.recipeId, ing.ingredientText, e.target.checked)
                                }
                                aria-label={ing.onHand ? "Mark as need to buy" : "Mark as on hand"}
                              />
                            </td>
                            <td className={ing.onHand ? "text-muted text-decoration-line-through" : undefined}>
                              {ing.ingredientText}
                            </td>
                            {onAlwaysHave && (
                              <td style={{ width: 44 }} className="text-end p-0">
                                <ShoppingItemMenu
                                  itemLabel={ing.ingredientText}
                                  actions={[
                                    { label: "Always have this", onSelect: () => onAlwaysHave(ing.ingredientText) },
                                  ]}
                                />
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
