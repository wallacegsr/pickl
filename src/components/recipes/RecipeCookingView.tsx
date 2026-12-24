"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Form } from "react-bootstrap";
import { CookingPot } from "lucide-react";
import { isIngredientHeading, splitSteps } from "@/lib/ingredients";
import { convertText, ingredientLine } from "@/lib/recipeAmounts";
import type { UnitSystem } from "@/lib/unitSystem";
import CookMode from "./CookMode";
import { CookTimerTray, StepText } from "./CookTimers";
import { UnitsSelect, useRecipeUnits } from "./RecipeUnits";
import ServingsScaler from "./ServingsScaler";
import { useCookTimers } from "./useCookTimers";
import { formatFactor, formatServes, useRecipeScale } from "./useRecipeScale";
import { useWakeLock } from "./useWakeLock";
// The recipe page's own rules (hero, toolbar, method, inline timers). Here
// rather than in globals.css because this view is what both the signed-in
// recipe page and the public share page are built around.
import "@/styles/ui-recipe-page.css";

/**
 * Ingredients and method, laid out for cooking from, with the "Start
 * cooking" bar above them.
 *
 * Ingredients can be ticked off as they go in, and a step can be tapped to
 * mark your place. Both are for this cook only: remembered in this browser
 * tab for the recipe (so a refresh or a glance at another page doesn't lose
 * your place), never saved to the account, and cleared with "Start over".
 * They are not the shopping list's ticks, which mean "we have this".
 *
 * Ticks are keyed by line index, not by the line's text, so they survive the
 * amounts being rescaled (useRecipeScale) or shown in other units
 * (useRecipeUnits) — the line changes, its place in the list doesn't. The
 * servings control sits at the top of the ingredients, the only thing it
 * changes. Units change the method too, but are offered in the same place:
 * the amounts are where someone sees they need them. A recipe with nothing to
 * convert doesn't offer them.
 *
 * The waits a step mentions are timers where they're written (StepText,
 * useCookTimers). "Start cooking" opens cook mode, one step at a time;
 * `?cook=1` on the URL opens it directly, which is how a link straight into
 * cooking (the bottom bar's Cook tab) works. Opening it from here pushes that
 * parameter as a history entry, so a phone's back button leaves cook mode
 * rather than the recipe.
 *
 * `actions` sit beside Start cooking (the recipe page's "We made it"), and
 * `children` between that bar and the columns (the recipe's notes): the bar
 * has to be here, where cook mode's state is, but it reads as part of the
 * page's header.
 */

const noSubscribe = () => () => {};

/** The query parameter that opens cook mode. Linked to from outside this page. */
export const COOK_PARAM = "cook";

export default function RecipeCookingView({
  recipeId,
  recipeName,
  ingredients,
  instructions,
  servings,
  ownUnits = null,
  actions,
  children,
}: {
  /** Only keys this browser tab's state (ticks, place, timers). The public page passes its own key. */
  recipeId: string;
  recipeName: string;
  ingredients: string[];
  instructions: string;
  servings: number | null;
  /** The units the reader has chosen for every recipe. Left out on the public page, which can't know. */
  ownUnits?: UnitSystem | null;
  /** Beside "Start cooking". */
  actions?: ReactNode;
  /** Between the Start cooking bar and the ingredients and method. */
  children?: ReactNode;
}) {
  const steps = splitSteps(instructions);
  const storageKey = `pickl-cooking-${recipeId}`;
  const [used, setUsed] = useState<Set<number>>(new Set());
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [keepAwake, setKeepAwake] = useState(false);

  const params = useSearchParams();
  const cookOpen = params.get(COOK_PARAM) === "1" && steps.length > 0;
  // The dialog is drawn only after hydration. Arriving with ?cook=1 the server
  // would otherwise render it open, but react-bootstrap's Modal draws nothing
  // on the server, so the first browser render disagreed and React threw the
  // page away. False on the server and while hydrating, true straight after.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  // Whether this page pushed the cook-mode history entry, so Exit can pop it.
  // Forgotten whenever cook mode closes some other way (the back button).
  const pushedCook = useRef(false);
  useEffect(() => {
    if (!cookOpen) pushedCook.current = false;
  }, [cookOpen]);

  const scale = useRecipeScale(servings);
  const { units, setUnits, keep: keepUnits, keeping } = useRecipeUnits(ownUnits);
  const lines = ingredients.map((line) => ingredientLine(line, { factor: scale.factor, units }));
  const changesIn = (to: UnitSystem) =>
    ingredients.some((line) => ingredientLine(line, { units: to }) !== line) ||
    steps.some((step) => convertText(step, to) !== step);
  const converted = changesIn(units);
  const canConvert = changesIn("metric") || changesIn("imperial");
  // Cook mode has no controls beside its list, so it says what the amounts
  // are for; the page's note sits under the control that says it.
  const scaleNote = !scale.scaled
    ? null
    : scale.base !== null
      ? `For ${formatServes(scale.serves ?? scale.base)}, scaled from ${formatServes(scale.base)}`
      : `Scaled ${formatFactor(scale.factor)}`;
  const cookNote = [scaleNote, converted && `Converted to ${units}`].filter(Boolean).join(" · ");
  const pageScaleNote = !scale.scaled
    ? null
    : scale.base !== null
      ? `Scaled from ${formatServes(scale.base)}`
      : `Scaled ${formatFactor(scale.factor)}`;

  const timers = useCookTimers(recipeId);
  const wakeLock = useWakeLock(keepAwake || cookOpen);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null");
      if (saved) {
        // sessionStorage is only readable after mount; restoring from it is an external-system sync.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUsed(new Set(saved.used ?? []));
        setCurrentStep(saved.step ?? null);
      }
    } catch {
      // Nothing saved, or storage unavailable: start fresh.
    }
  }, [storageKey]);

  function save(nextUsed: Set<number>, nextStep: number | null) {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify({ used: [...nextUsed], step: nextStep }));
    } catch {
      // Still works for this view.
    }
  }

  function toggleIngredient(i: number) {
    const next = new Set(used);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setUsed(next);
    save(next, currentStep);
  }

  function chooseStep(i: number) {
    const next = currentStep === i ? null : i;
    setCurrentStep(next);
    save(used, next);
  }

  function goToStep(i: number) {
    setCurrentStep(i);
    save(used, i);
  }

  function cookUrl(open: boolean): string {
    const url = new URL(window.location.href);
    if (open) url.searchParams.set(COOK_PARAM, "1");
    else url.searchParams.delete(COOK_PARAM);
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function openCookMode() {
    if (currentStep === null) goToStep(0);
    pushedCook.current = true;
    window.history.pushState(null, "", cookUrl(true));
  }

  function exitCookMode() {
    if (pushedCook.current) {
      pushedCook.current = false;
      window.history.back();
    } else {
      // Arrived with ?cook=1 (a link, a reload): there is no entry of ours to
      // pop, and going back would leave the recipe altogether.
      window.history.replaceState(null, "", cookUrl(false));
    }
  }

  const started = used.size > 0 || currentStep !== null;
  const hasToolbar = steps.length > 0 || Boolean(actions);

  return (
    <>
      {hasToolbar && (
        <div className="pickl-recipe-toolbar">
          {steps.length > 0 && (
            <Button variant="primary" onClick={openCookMode}>
              <CookingPot size={18} className="me-2" aria-hidden="true" />
              Start cooking
            </Button>
          )}
          {actions}
        </div>
      )}

      {children}

      <div className="pickl-recipe-columns">
        <section className="pickl-recipe-ingredients" aria-labelledby="recipe-ingredients-heading">
          <div className="pickl-recipe-colhead">
            <h2 className="h5 mb-0" id="recipe-ingredients-heading">
              Ingredients
            </h2>
            {canConvert && <UnitsSelect units={units} setUnits={setUnits} />}
          </div>
          <ServingsScaler servings={servings} />
          {pageScaleNote && (
            <p className="pickl-scale-note">
              {pageScaleNote}
              <span aria-hidden="true"> · </span>
              <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={scale.reset}>
                Reset
              </button>
            </p>
          )}
          {(converted || (canConvert && keepUnits)) && (
            <p className="pickl-scale-note">
              {converted && "Converted and rounded"}
              {converted && keepUnits && <span aria-hidden="true"> · </span>}
              {keepUnits && (
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 align-baseline"
                  onClick={keepUnits}
                  disabled={keeping}
                >
                  {units === "original" ? "Always show as written" : `Always use ${units}`}
                </button>
              )}
            </p>
          )}
          {lines.length === 0 ? (
            <p className="text-body-secondary mt-3">No ingredients listed.</p>
          ) : (
            <ul className="pickl-ingredient-list">
              {lines.map((line, i) =>
                isIngredientHeading(line) ? (
                  <li key={i} className="pickl-ingredient-heading">
                    {line}
                  </li>
                ) : (
                  <li key={i}>
                    <Form.Check
                      id={`ingredient-${i}`}
                      type="checkbox"
                      className={`pickl-ingredient${used.has(i) ? " is-used" : ""}`}
                      checked={used.has(i)}
                      onChange={() => toggleIngredient(i)}
                      label={line}
                    />
                  </li>
                )
              )}
            </ul>
          )}
        </section>
        <section aria-labelledby="recipe-method-heading">
          <div className="pickl-recipe-colhead">
            <h2 className="h5 mb-0" id="recipe-method-heading">
              Method
            </h2>
            <div className="ms-auto d-flex align-items-center gap-3">
              {started && (
                <Button
                  variant="link"
                  size="sm"
                  className="p-0"
                  onClick={() => {
                    setUsed(new Set());
                    setCurrentStep(null);
                    save(new Set(), null);
                  }}
                >
                  Start over
                </Button>
              )}
              {wakeLock.supported && (
                <Form.Check
                  type="switch"
                  id="keep-screen-on"
                  className="pickl-keep-awake"
                  label="Keep screen on"
                  checked={keepAwake}
                  onChange={(e) => setKeepAwake(e.target.checked)}
                />
              )}
            </div>
          </div>
          {steps.length === 0 ? (
            <p className="text-body-secondary">No method written yet.</p>
          ) : (
            <ol className="pickl-method">
              {steps.map((step, i) => {
                const active = currentStep === i;
                return (
                  // The whole step marks your place for a mouse or a finger;
                  // the number is the same switch for a keyboard. Not one
                  // big button any more: the timers in the text are buttons,
                  // and a button can't hold buttons.
                  <li
                    key={i}
                    className={`pickl-method-step${active ? " is-current" : ""}`}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("button, a")) return;
                      // Selecting a phrase to copy isn't choosing the step.
                      if (window.getSelection()?.isCollapsed === false) return;
                      chooseStep(i);
                    }}
                  >
                    <button
                      type="button"
                      className="pickl-method-num"
                      onClick={() => chooseStep(i)}
                      aria-pressed={active}
                      aria-label={`Step ${i + 1}`}
                      aria-describedby={`step-text-${i}`}
                      title={active ? "You're here. Tap again to clear" : "Mark this as the step you're on"}
                    >
                      {i + 1}
                    </button>
                    <p className="pickl-method-text" id={`step-text-${i}`}>
                      <StepText stepIndex={i} text={step} units={units} timers={timers} />
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Cook mode traps focus inside itself, so it draws its own tray. */}
      {!cookOpen && <CookTimerTray timers={timers} />}

      <CookMode
        show={cookOpen && hydrated}
        recipeName={recipeName}
        steps={steps}
        units={units}
        step={currentStep ?? 0}
        onStep={goToStep}
        onExit={exitCookMode}
        ingredients={lines}
        used={used}
        onToggleIngredient={toggleIngredient}
        amountsNote={cookNote}
        timers={timers}
        wakeLockActive={wakeLock.active}
      />
    </>
  );
}
