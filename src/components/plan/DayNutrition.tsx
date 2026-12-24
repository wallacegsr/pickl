"use client";

import { useState } from "react";
import Link from "next/link";
import type { MealType } from "@/db/schema";
import type { PlanDayData } from "@/components/PlanView";
import NutritionFacts from "@/components/NutritionFacts";
import Sheet from "@/components/ui/Sheet";
import { addUp, nutritionFacts, type Nutrition } from "@/lib/nutrition";
import PlanDate, { useBrowserLocale } from "./PlanDate";

const MEALS: [MealType, string][] = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
];

/**
 * What a day on the plan adds up to for one person, under its date, and where
 * the number comes from when it is tapped.
 *
 * One serving of each thing planned: the plan doesn't know who has seconds. A
 * recipe with no figures, or a note such as "Eating out", is food all the same,
 * so the total says "at least" (a +) rather than passing for the whole day. A
 * day with no figures at all shows nothing.
 */
export default function DayNutrition({ day }: { day: PlanDayData }) {
  const [open, setOpen] = useState(false);
  const locale = useBrowserLocale();

  const eaten = MEALS.flatMap(([mealType, meal]) => {
    const { note, recipes } = day.meals[mealType];
    const lines: { id: string; meal: string; name: string; recipeId?: string; nutrition: Nutrition | null }[] =
      recipes.map((p) => ({
        id: p.entryId,
        meal,
        name: p.recipe.name,
        recipeId: p.recipe.id,
        nutrition: p.nutrition ?? null,
      }));
    if (note) lines.push({ id: note.entryId, meal, name: note.text, nutrition: null });
    return lines;
  });
  const sum = addUp(eaten.map((e) => e.nutrition));
  if (!sum) return null;

  const facts = nutritionFacts(sum.total, { atLeast: sum.atLeast, locale });
  // Calories, or the first figure there is.
  const headline = facts[0]!;
  const partial = facts.some((f) => sum.atLeast[f.key]);

  return (
    <>
      <button type="button" className="pickl-day-nutrition" onClick={() => setOpen(true)}>
        {headline.value} {headline.unit}
        <span className="visually-hidden"> per person on {day.dayOfWeek}. See what it adds up from</span>
      </button>

      <Sheet
        show={open}
        title={`${day.dayOfWeek}’s nutrition`}
        subtitle={
          <>
            <PlanDate date={day.date} /> · one serving of each meal
          </>
        }
        onClose={() => setOpen(false)}
      >
        <div className="p-3">
          <NutritionFacts facts={facts} className="is-total mb-1" />
          {partial && (
            <p className="small text-body-secondary mb-2">
              + means at least: not everything planned has that number.
            </p>
          )}
          <ul className="pickl-nutrition-meals">
            {eaten.map((e) => (
              <li key={e.id}>
                <span className="pickl-nutrition-meal">{e.meal}</span>
                {e.recipeId ? <Link href={`/recipes/${e.recipeId}`}>{e.name}</Link> : <em>{e.name}</em>}
                {e.nutrition ? (
                  <NutritionFacts facts={nutritionFacts(e.nutrition, { locale })} />
                ) : (
                  <span className="d-block small text-body-secondary">
                    {e.recipeId ? "This recipe has no nutrition, so it isn’t counted." : "A note, so it isn’t counted."}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="small text-body-secondary mt-3 mb-0">
            Don’t want this on your plan? Turn it off in{" "}
            <Link href="/preferences?section=appearance">Preferences</Link>.
          </p>
        </div>
      </Sheet>
    </>
  );
}
