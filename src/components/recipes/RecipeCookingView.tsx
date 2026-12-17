"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Col, Form, Row } from "react-bootstrap";
import { CookingPot } from "lucide-react";
import { splitSteps } from "@/lib/ingredients";
import { scaleIngredientLine } from "@/lib/ingredientParse";
import CookMode from "./CookMode";
import { CookTimerTray, TimerChips } from "./CookTimers";
import { useCookTimers } from "./useCookTimers";
import { formatFactor, formatServes, useRecipeScale } from "./useRecipeScale";
import { useWakeLock } from "./useWakeLock";

/**
 * Ingredients and method, laid out for cooking from.
 *
 * Ingredients can be ticked off as they go in, and a step can be tapped to
 * mark your place. Both are for this cook only: remembered in this browser
 * tab for the recipe (so a refresh or a glance at another page doesn't lose
 * your place), never saved to the account, and cleared with "Start over".
 * They are not the shopping list's ticks, which mean "we have this".
 *
 * Ticks are keyed by line index, not by the line's text, so they survive the
 * amounts being rescaled (useRecipeScale) — the line changes, its place in
 * the list doesn't.
 *
 * Steps that mention a wait get timer chips (useCookTimers). "Start cooking"
 * opens cook mode, one step at a time; `?cook=1` on the URL opens it directly,
 * which is how a link straight into cooking (the bottom bar's Cook tab) works.
 * Opening it from here pushes that parameter as a history entry, so a phone's
 * back button leaves cook mode rather than the recipe.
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
}: {
  /** Only keys this browser tab's state (ticks, place, timers). The public page passes its own key. */
  recipeId: string;
  recipeName: string;
  ingredients: string[];
  instructions: string;
  servings: number | null;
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
  const lines = ingredients.map((line) => scaleIngredientLine(line, scale.factor));
  const scaleNote = !scale.scaled
    ? null
    : scale.base !== null
      ? `For ${formatServes(scale.serves ?? scale.base)}, scaled from ${formatServes(scale.base)}`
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

  return (
    <>
      <Row className="g-4">
        <Col lg={4}>
          <section className="pickl-recipe-ingredients">
            <h3 className="h5 mb-1">Ingredients</h3>
            {scaleNote && (
              <p className="small text-body-secondary mb-2">
                {scaleNote}
                <button type="button" className="btn btn-link btn-sm p-0 ms-2 align-baseline" onClick={scale.reset}>
                  Reset
                </button>
              </p>
            )}
            {lines.length === 0 ? (
              <p className="text-body-secondary">No ingredients listed.</p>
            ) : (
              <div className={scaleNote ? undefined : "mt-2"}>
                {lines.map((line, i) => (
                  <Form.Check
                    key={i}
                    id={`ingredient-${i}`}
                    type="checkbox"
                    className="mb-1"
                    checked={used.has(i)}
                    onChange={() => toggleIngredient(i)}
                    label={
                      <span className={used.has(i) ? "text-decoration-line-through text-body-secondary" : undefined}>
                        {line}
                      </span>
                    }
                  />
                ))}
              </div>
            )}
          </section>
        </Col>
        <Col lg={8}>
          <section>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <h3 className="h5 mb-0">Method</h3>
              {steps.length > 0 && (
                <Button size="sm" variant="primary" className="ms-2" onClick={openCookMode}>
                  <CookingPot size={16} className="me-1" aria-hidden="true" />
                  Start cooking
                </Button>
              )}
              <div className="ms-auto d-flex align-items-center gap-3">
                {wakeLock.supported && (
                  <Form.Check
                    type="switch"
                    id="keep-screen-on"
                    className="mb-0 small"
                    label="Keep screen on"
                    checked={keepAwake}
                    onChange={(e) => setKeepAwake(e.target.checked)}
                  />
                )}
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
              </div>
            </div>
            {steps.length === 0 ? (
              <p className="text-body-secondary">No method written yet.</p>
            ) : (
              <ol className="ps-0 mb-0" style={{ listStyle: "none" }}>
                {steps.map((step, i) => {
                  const active = currentStep === i;
                  return (
                    <li key={i} className="mb-2">
                      <button
                        type="button"
                        onClick={() => chooseStep(i)}
                        aria-pressed={active}
                        className={`w-100 text-start border rounded p-2 d-flex gap-2 ${
                          active ? "border-primary bg-primary-subtle" : "bg-transparent"
                        }`}
                        style={{ color: "inherit" }}
                        title={active ? "Tap again to clear" : "Mark this as the step you're on"}
                      >
                        {steps.length > 1 && (
                          <span className="fw-semibold text-body-secondary" style={{ minWidth: "1.5rem" }}>
                            {i + 1}.
                          </span>
                        )}
                        <span style={{ whiteSpace: "pre-wrap" }}>{step}</span>
                      </button>
                      {/* Outside the step's button: a button can't hold buttons. */}
                      <div className={steps.length > 1 ? "pickl-step-timers" : "mt-1"}>
                        <TimerChips stepIndex={i} text={step} timers={timers} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </Col>
      </Row>

      {/* Cook mode traps focus inside itself, so it draws its own tray. */}
      {!cookOpen && <CookTimerTray timers={timers} />}

      <CookMode
        show={cookOpen && hydrated}
        recipeName={recipeName}
        steps={steps}
        step={currentStep ?? 0}
        onStep={goToStep}
        onExit={exitCookMode}
        ingredients={lines}
        used={used}
        onToggleIngredient={toggleIngredient}
        scaleNote={scaleNote}
        timers={timers}
        wakeLockActive={wakeLock.active}
      />
    </>
  );
}
