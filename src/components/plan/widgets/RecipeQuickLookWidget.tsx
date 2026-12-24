"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { MealType } from "@/db/schema";
import { splitIngredients } from "@/lib/ingredients";
import { MEAL_ORDER, isMealOver } from "@/lib/mealTimes";
import { ingredientLine } from "@/lib/recipeAmounts";
import type { PlanDayData } from "@/components/PlanView";
import RecipeThumb from "@/components/recipes/RecipeThumb";
import { usePlanContext } from "../PlanContext";
import CookNudge from "./CookNudge";
import PlanDate from "../PlanDate";

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/** How often to re-check which meal is next, so an open page moves on. */
const RECHECK_MS = 60_000;

/**
 * The first planned meal that isn't over yet: the rest of today, then the
 * following days of the week on screen. Empty slots are skipped, so an
 * unplanned lunch doesn't hide the dinner that is planned.
 *
 * When a meal counts as over lives in src/lib/mealTimes.ts, shared with the
 * phone bar's Cook button (src/lib/nextMealToCook.ts), so "next" means the
 * same thing in both places.
 */
export function nextPlannedMeal(days: PlanDayData[], today: string, minutesNow: number) {
  for (const day of days) {
    if (day.date < today) continue;
    for (const meal of MEAL_ORDER) {
      if (isMealOver(day.date, meal, today, minutesNow)) continue;
      const first = day.meals[meal]?.recipes[0];
      if (first) return { day, meal, planned: first };
    }
  }
  return null;
}

/**
 * Cover photo ids already asked for, recipe id → photo id (null: no photo).
 * Module scope so coming back to the page, and the minute tick that re-picks
 * the same meal, don't ask again.
 */
const coverCache = new Map<string, string | null>();

function useCoverPhoto(recipeId: string | null): string | null {
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!recipeId || coverCache.has(recipeId)) return;
    let cancelled = false;
    fetch(`/api/recipes/covers?ids=${encodeURIComponent(recipeId)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        coverCache.set(recipeId, data?.covers?.[recipeId] ?? null);
        if (!cancelled) setVersion((v) => v + 1);
      })
      .catch(() => {
        // No thumbnail is a fine answer; the widget is complete without one.
      });
    return () => {
      cancelled = true;
    };
  }, [recipeId]);
  return recipeId ? coverCache.get(recipeId) ?? null : null;
}

export function whenLabel(date: string, today: string, meal: MealType, dayOfWeek: string): string {
  const tomorrow = new Date(`${today}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  const tomorrowStr = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  if (date === today) return meal === "dinner" ? "Tonight" : "Today";
  if (date === tomorrowStr) return "Tomorrow";
  return dayOfWeek;
}

/**
 * A glance at the next meal: whichever planned meal comes up next, with its
 * tags and ingredients. Nothing else — searching the jar is the Recipes
 * page's job.
 *
 * The meal itself needs no server round-trip: `days` says what is planned,
 * and `plannedRecipes` has those recipes' tags and ingredient text. Two small
 * extras are fetched after mount and never hold up the first paint: the
 * recipe's cover thumbnail (/api/recipes/covers) and the "How was it?" nudge
 * about a recent meal (CookNudge).
 */
export default function RecipeQuickLookWidget() {
  const { days, today, plannedRecipes, units, scope, requestedUserId } = usePlanContext();

  // The clock is read after mount, not during render: the server's time and
  // timezone are not the viewer's, and rendering with them would disagree
  // with the browser. Until then, treat it as the start of the day.
  const [minutesNow, setMinutesNow] = useState(0);
  useEffect(() => {
    const read = () => {
      const now = new Date();
      setMinutesNow(now.getHours() * 60 + now.getMinutes());
    };
    read();
    const timer = window.setInterval(read, RECHECK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const next = nextPlannedMeal(days, today, minutesNow);
  // The first recipe in the slot is the one worth surfacing: a dessert or a
  // second main is detail the grid already shows.
  const recipe = next ? plannedRecipes[next.planned.recipe.id] ?? null : null;
  const viewingThisWeek = days.some((d) => d.date === today);
  const coverPhotoId = useCoverPhoto(next ? next.planned.recipe.id : null);

  return (
    <section aria-label="Next meal">
      {/* About a meal already eaten, so it sits above the next one rather
          than in the middle of it; renders nothing until it has something
          to ask. */}
      <CookNudge scope={scope} targetUserId={requestedUserId} today={today} />
      {next ? (
        <>
          <div className="d-flex align-items-start gap-2">
            <div className="flex-grow-1" style={{ minWidth: 0 }}>
              <div className="text-uppercase small text-body-secondary fw-semibold">
                {whenLabel(next.day.date, today, next.meal, next.day.dayOfWeek)}
                {/* Another week's "Sunday" needs its date to be told from this one. */}
                {!viewingThisWeek && (
                  <>
                    {" "}
                    <PlanDate date={next.day.date} />
                  </>
                )}{" "}
                — {MEAL_LABELS[next.meal]}
              </div>
              {/* If a planned recipe has since gone private, the plan still
                  carries its name; its details are not this viewer's to see. */}
              <Link
                href={`/recipes/${next.planned.recipe.id}`}
                className="fw-semibold link-body-emphasis d-inline-block"
                title="Open the recipe"
              >
                {next.planned.recipe.name} →
              </Link>
            </div>
            {/* Only when there is a photo: a placeholder here would be a
                blank square in a widget whose job is to be glanceable. */}
            {coverPhotoId && (
              <RecipeThumb
                recipeId={next.planned.recipe.id}
                name={next.planned.recipe.name}
                photoId={coverPhotoId}
                size={64}
              />
            )}
          </div>
          {recipe && recipe.tags.length > 0 && (
            <div className="pickl-tags mt-2">
              {recipe.tags.map((tag) => (
                <span key={tag} className="pickl-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {recipe ? (
            <ul className="small mb-0 mt-2 ps-3">
              {splitIngredients(recipe.ingredients).map((line) => (
                <li key={line}>{ingredientLine(line, { units })}</li>
              ))}
            </ul>
          ) : (
            <div className="small text-body-secondary mt-1">
              Ingredients aren&apos;t available for this recipe here.
            </div>
          )}
        </>
      ) : (
        <>
          <div className="text-uppercase small text-body-secondary fw-semibold">Next meal</div>
          <div className="text-muted fst-italic">
            {viewingThisWeek
              ? "Nothing else planned this week — the jar's still shut."
              : days.some((d) => d.date > today)
                ? "Nothing planned for this week yet — the jar's still shut."
                : "This week is over. Go back to the current one to see what's next."}
          </div>
        </>
      )}
    </section>
  );
}
