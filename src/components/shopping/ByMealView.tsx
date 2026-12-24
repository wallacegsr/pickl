"use client";

import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import type { MealType } from "@/db/schema";
import type { StapleLike } from "@/lib/pantryStapleMatch";
import { dayNamer, type DayInput, type ExtraInput } from "@/lib/shoppingCombine";
import PlanDate from "@/components/plan/PlanDate";
import CrossedOffGroup from "./CrossedOffGroup";
import ShoppingItemMenu from "./ShoppingItemMenu";
import ShoppingRow from "./ShoppingRow";
import { useCrossOff } from "./useCrossOff";

const lineRow = (date: string, meal: { mealType: MealType; recipeId: string }, text: string) =>
  `${date}|${meal.mealType}|${meal.recipeId}|${text}`;
const extraRow = (id: string) => `extra|${id}`;

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/**
 * The By meal shopping list: day → meal → recipe, each line ticked on its
 * own, then what was added by hand. Lines a pantry staple covers are not
 * listed here — they wait in the cupboard group below — and ticked lines and
 * extras drop to "Crossed off" at the bottom, saying which meal they were for.
 */
export default function ByMealView({
  days,
  showDayHeadings,
  readLine,
  stapleOf,
  extras,
  onToggle,
  onToggleExtra,
  onRemoveExtra,
  onAlwaysHave,
}: {
  days: DayInput[];
  showDayHeadings: boolean;
  /** A recipe's line as this person reads it, in their units. Everything but the words on screen goes by the original. */
  readLine: (text: string) => string;
  stapleOf: (text: string) => StapleLike | null;
  /**
   * What was added by hand. It belongs to a week, not a day, so it shows
   * under Today too: on today's trip to the shop it is still what you
   * went for.
   */
  extras: ExtraInput[];
  onToggle: (date: string, mealType: MealType, recipeId: string, ingredientText: string, onHand: boolean) => void;
  onToggleExtra: (id: string, onHand: boolean) => void;
  onRemoveExtra: (id: string) => void;
  /** Absent when staples can't be added from here. */
  onAlwaysHave?: (ingredientText: string) => void;
}) {
  const baseId = useId();
  const cross = useCrossOff(
    new Map([
      ...days.flatMap((day) =>
        day.meals.flatMap((meal) =>
          meal.ingredients
            .filter((ing) => !stapleOf(ing.ingredientText))
            .map((ing) => [lineRow(day.date, meal, ing.ingredientText), ing.onHand] as const)
        )
      ),
      ...extras.map((extra) => [extraRow(extra.id), extra.onHand] as const),
    ])
  );
  const nameDay = dayNamer(days);
  const showsOpen = (key: string, onHand: boolean) => !onHand || cross.isLingering(key);

  const crossedOff: ReactNode[] = [];
  let tickedCount = 0;

  const dayBlocks = days.map((day, d) => (
    <div key={day.date} className="pickl-shop-day-block">
      {showDayHeadings && (
        <h6 className="pickl-shop-day">
          {day.dayOfWeek} <PlanDate date={day.date} className="pickl-shop-day-date" />
        </h6>
      )}
      {day.meals.map((meal, m) => {
        const toBuy = meal.ingredients.filter((ing) => !stapleOf(ing.ingredientText));
        const heading = `${MEAL_LABELS[meal.mealType]} — ${meal.recipeName}`;
        const rows: ReactNode[] = [];
        toBuy.forEach((ing, i) => {
          const key = lineRow(day.date, meal, ing.ingredientText);
          const line = readLine(ing.ingredientText);
          const row = (
            <ShoppingRow
              key={key}
              id={`${baseId}-${d}-${m}-${i}`}
              rowKey={key}
              checked={ing.onHand}
              onChange={(checked, input) => {
                cross.pressed(key, input, checked);
                onToggle(day.date, meal.mealType, meal.recipeId, ing.ingredientText, checked);
              }}
              label={line}
              ariaLabel={ing.onHand ? `Mark ${line} as need to buy` : `Mark ${line} as on hand`}
              sub={showsOpen(key, ing.onHand) ? undefined : showDayHeadings ? `${nameDay(day)} · ${heading}` : heading}
              lingering={cross.isLingering(key)}
              arriving={cross.isArriving(key)}
              actions={
                onAlwaysHave && (
                  <ShoppingItemMenu
                    itemLabel={line}
                    actions={[{ label: "Always have this", onSelect: () => onAlwaysHave(ing.ingredientText) }]}
                  />
                )
              }
            />
          );
          if (ing.onHand) tickedCount++;
          if (showsOpen(key, ing.onHand)) rows.push(row);
          else crossedOff.push(row);
        });
        return (
          // Keyed by recipe too: a slot can hold two, and keying on the meal
          // alone gave React duplicate keys for the same dinner.
          <div key={`${day.date}-${meal.mealType}-${meal.recipeId}`} className="pickl-shop-group">
            <div className="pickl-shop-meal">{heading}</div>
            {/* Ingredients are optional on a recipe, so a planned meal can have
                none. Say so rather than rendering an empty list. */}
            {meal.ingredients.length === 0 ? (
              <p className="pickl-shop-empty">No ingredients listed for this one.</p>
            ) : toBuy.length === 0 ? (
              <p className="pickl-shop-empty">Everything for this one is already in the cupboard.</p>
            ) : rows.length === 0 ? (
              <p className="pickl-shop-empty">All crossed off.</p>
            ) : (
              <ul className="pickl-shop-list">{rows}</ul>
            )}
          </div>
        );
      })}
    </div>
  ));

  const extraRows: ReactNode[] = [];
  extras.forEach((extra, i) => {
    const key = extraRow(extra.id);
    const row = (
      <ShoppingRow
        key={key}
        id={`${baseId}-x${i}`}
        rowKey={key}
        checked={extra.onHand}
        onChange={(checked, input) => {
          cross.pressed(key, input, checked);
          onToggleExtra(extra.id, checked);
        }}
        label={extra.text}
        ariaLabel={extra.onHand ? `Mark ${extra.text} as need to buy` : `Mark ${extra.text} as on hand`}
        sub={showsOpen(key, extra.onHand) ? undefined : "Added by hand"}
        lingering={cross.isLingering(key)}
        arriving={cross.isArriving(key)}
        actions={
          <button
            type="button"
            className="pickl-shop-iconbtn"
            onClick={() => onRemoveExtra(extra.id)}
            aria-label={`Remove ${extra.text}`}
            title="Remove"
          >
            <X size={16} aria-hidden="true" />
          </button>
        }
      />
    );
    if (extra.onHand) tickedCount++;
    if (showsOpen(key, extra.onHand)) extraRows.push(row);
    else crossedOff.push(row);
  });

  return (
    <>
      <div className="pickl-shop-open">
        {dayBlocks}
        {extraRows.length > 0 && (
          <section aria-labelledby={`${baseId}-extras-heading`} className="pickl-shop-group">
            <h6 id={`${baseId}-extras-heading`} className="pickl-shop-meal">
              Added by hand
            </h6>
            <ul className="pickl-shop-list">{extraRows}</ul>
          </section>
        )}
      </div>
      <CrossedOffGroup count={tickedCount}>{crossedOff}</CrossedOffGroup>
    </>
  );
}
