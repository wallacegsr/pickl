"use client";

import { useId, useState } from "react";
import { Alert, Button, Form } from "react-bootstrap";
import SpinTagPicker from "./SpinTagPicker";
import type { MealType } from "@/db/schema";
import JarShake from "@/components/JarShake";
import PickleCrunch from "@/components/PickleCrunch";
import { usePlanContext } from "../PlanContext";

/**
 * Hover text for the two pick buttons. Their names are playful, so the real
 * behaviour has to be stated somewhere — these describe what the endpoints
 * behind them actually do (see /api/plan/spin-today and /api/plan/spin-week,
 * and getRemainingDaysInWeek in src/lib/dates.ts for the week's end).
 */
const CRUNCH_TIME_HINT =
  "Pick a random recipe for each meal ticked above, for today only. Prefers recipes not already used elsewhere this week, and asks before replacing a meal you've already planned.";
const SHAKE_JAR_HINT =
  "Fill each meal ticked above for every remaining day of this week — today through Saturday — with random recipes, without repeating a recipe within the same meal, and leaning towards the ones your household rates highly. Skips days that already have a pick unless you tip them out. Repeating meals and notes such as \"Eating out\" always stay.";

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner"];
const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

type ShakeState = ReturnType<typeof usePlanContext>;

/**
 * One line saying what a shake will do with the options as they stand —
 * "Dinner · any recipe", "Dinner + dessert · favourites · Vegetarian" — so the
 * compact phone panel can keep them folded away without hiding what they are.
 */
export function shakeOptionsSummary(state: {
  selectedMeals: MealType[];
  includeDessert: boolean;
  spinFavoritesOnly: boolean;
  spinTags: string[];
  spinTagMatch: "all" | "any";
  overwriteWeek: boolean;
}): string {
  const meals = MEAL_TYPES.filter((mt) => state.selectedMeals.includes(mt)).map((mt) =>
    MEAL_LABELS[mt].toLowerCase()
  );
  if (state.includeDessert && meals.length > 0) meals.push("dessert");
  const mealPart = meals.length
    ? meals.join(" + ").replace(/^./, (c) => c.toUpperCase())
    : "No meals ticked";

  const filters: string[] = [];
  if (state.spinFavoritesOnly) filters.push("favourites");
  if (state.spinTags.length > 0) {
    filters.push(state.spinTags.join(state.spinTagMatch === "any" ? " or " : " + "));
  }
  const parts = [mealPart, ...(filters.length ? filters : ["any recipe"])];
  // The one destructive option is worth saying out loud even when folded.
  if (state.overwriteWeek) parts.push("replaces planned meals");
  return parts.join(" · ");
}

function MealChecks({ state, idPrefix }: { state: ShakeState; idPrefix: string }) {
  const { selectedMeals, toggleMeal, includeDessert, setIncludeDessert } = state;
  return (
    <>
      {MEAL_TYPES.map((mt) => (
        <Form.Check
          key={mt}
          type="checkbox"
          id={`${idPrefix}meal-${mt}`}
          label={MEAL_LABELS[mt]}
          checked={selectedMeals.includes(mt)}
          onChange={() => toggleMeal(mt)}
          inline
        />
      ))}
      <Form.Check
        type="checkbox"
        id={`${idPrefix}dessert`}
        label="Dessert"
        checked={includeDessert}
        onChange={() => setIncludeDessert(!includeDessert)}
        // Says where it lands, because "Dessert" alone does not: it is not a
        // slot of its own, it joins the last meal ticked above.
        title="Also pick a dessert, added to the last meal ticked above"
        inline
      />
    </>
  );
}

function OnlyFrom({ state, idPrefix }: { state: ShakeState; idPrefix: string }) {
  const { spinFavoritesOnly, setSpinFavoritesOnly, spinTagOptions, spinTags, setSpinTags, spinTagMatch, setSpinTagMatch } =
    state;
  return (
    <>
      <Form.Check
        type="checkbox"
        id={`${idPrefix}favorites`}
        label="★ My favorites"
        title="Pick only recipes you have starred"
        checked={spinFavoritesOnly}
        onChange={(e) => setSpinFavoritesOnly(e.target.checked)}
        inline
      />
      {spinTagOptions.length > 0 && (
        <SpinTagPicker
          options={spinTagOptions}
          selected={spinTags}
          onChange={setSpinTags}
          match={spinTagMatch}
          onMatchChange={setSpinTagMatch}
        />
      )}
    </>
  );
}

function PickButtons({ state }: { state: ShakeState }) {
  const { crunchingToday, shakingWeek, onCrunchToday, onShakeWeek } = state;
  return (
    <>
      {/* Two different actions, two different animations: today's pick
          crunches a pickle, the week's pick shakes the jar. */}
      <Button
        variant="success"
        title={CRUNCH_TIME_HINT}
        onClick={onCrunchToday}
        disabled={crunchingToday || shakingWeek}
      >
        {crunchingToday ? <PickleCrunch label="Crunching..." /> : "🥒 Crunch Time"}
      </Button>
      <Button
        variant="primary"
        title={SHAKE_JAR_HINT}
        onClick={onShakeWeek}
        disabled={crunchingToday || shakingWeek}
      >
        {shakingWeek ? <JarShake label="Shaking..." /> : "🫙 Weekly Picks"}
      </Button>
    </>
  );
}

function TipOut({ state, idPrefix }: { state: ShakeState; idPrefix: string }) {
  return (
    <Form.Check
      type="checkbox"
      id={`${idPrefix}overwrite-week`}
      label="Tip out picks I already have"
      // The playful label does not say what the option actually does, and
      // this one is destructive - it replaces meals you already planned.
      title="Overwrites meals you have already planned this week. Leave it off and Weekly Picks only fills the empty slots."
      checked={state.overwriteWeek}
      onChange={(e) => state.setOverwriteWeek(e.target.checked)}
    />
  );
}

/**
 * The phone version: the two buttons up front, everything that tunes them
 * folded behind "Options", with a summary of the current choice on the
 * button itself so nothing is hidden that matters.
 *
 * A disclosure (button + aria-expanded + aria-controls) rather than
 * <details>: the summary text needs to be the button's own content and
 * update live, and the panel is plain DOM below it in reading order, so a
 * screen reader meets the options right after the button that revealed them.
 */
function CompactShake({ state }: { state: ShakeState }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div>
      <div className="d-flex flex-wrap gap-2 mb-2">
        <PickButtons state={state} />
      </div>
      <button
        type="button"
        className="btn btn-link btn-sm px-0 text-start text-decoration-none pickl-shake-options-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true" className="pickl-shake-options-caret">
          {open ? "▾" : "▸"}
        </span>{" "}
        <span className="fw-semibold">Options</span>
        <span className="text-body-secondary"> — {shakeOptionsSummary(state)}</span>
      </button>
      <div id={panelId} hidden={!open} className="pt-2">
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <strong className="w-100 small">Meals to shake for</strong>
          <MealChecks state={state} idPrefix="spin-phone-" />
        </div>
        <div className="d-flex flex-wrap align-items-start gap-2 mb-3">
          <strong className="w-100 small">Only from</strong>
          <OnlyFrom state={state} idPrefix="spin-phone-" />
        </div>
        <TipOut state={state} idPrefix="spin-phone-" />
      </div>
    </div>
  );
}

/**
 * The meal checkboxes and the two pick buttons.
 *
 * The handlers, the in-flight flags and the 409 overwrite-confirmation modal
 * all still live in PlanView; this widget only renders the controls. That is
 * on purpose: the confirmation modal must survive this widget being taken
 * off the board mid-request, and a modal owned by a removable widget would
 * not.
 *
 * Two renderings, switched by CSS (`d-md-none` / `d-none d-md-block`) rather
 * than a viewport test in JS: the dashboard is server-rendered, and a JS
 * switch would paint the full desk panel on a phone and then fold it away
 * after hydration. Both read and write the same context state, so ticking a
 * box in one is ticking it in the other; the hidden one is display:none and
 * so out of the tab order and the accessibility tree. Desktop is exactly the
 * panel it always was.
 */
export default function ShakeControlsWidget() {
  const state = usePlanContext();
  const { isEditable, scope } = state;

  if (!isEditable) {
    return (
      <Alert variant="secondary" className="py-2 mb-0">
        {scope === "shared"
          ? "You have view-only access to the household calendar, so there's nothing to shake here."
          : "This plan is read-only."}
      </Alert>
    );
  }

  return (
    <>
      <div className="d-md-none">
        <CompactShake state={state} />
      </div>
      <div className="d-none d-md-block">
        <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
          <strong className="me-2">Meals to shake for:</strong>
          <MealChecks state={state} idPrefix="spin-" />
        </div>
        <div className="d-flex flex-wrap align-items-start gap-2 mb-3">
          <strong className="me-2 pt-1">Only from:</strong>
          <OnlyFrom state={state} idPrefix="spin-" />
        </div>
        <div className="d-flex flex-wrap gap-2 align-items-center">
          <PickButtons state={state} />
          {/* Kept its old id, "overwrite-week", for anything that points at it. */}
          <TipOut state={state} idPrefix="" />
        </div>
      </div>
    </>
  );
}
