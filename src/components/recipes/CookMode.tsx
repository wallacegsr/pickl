"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Modal } from "react-bootstrap";
import { ChevronLeft, ChevronRight, List, X } from "lucide-react";
import { CookTimerTray, StepText } from "./CookTimers";
import type { CookTimers } from "./useCookTimers";
import { useCookLog } from "./CookLog";
import { isIngredientHeading } from "@/lib/ingredients";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * Cook mode: the method one step at a time, full screen, in big type, for a
 * phone propped against the kettle.
 *
 * Previous and Next are large buttons at the bottom (a thumb's reach, and big
 * enough for a floury knuckle); arrow keys and a sideways swipe do the same.
 * The step shown is the page's own "where you are" marker, so leaving cook
 * mode keeps your place on the page and coming back resumes it. The
 * ingredients, scaled and in the units of the page, are a drawer away, and ticking one off
 * there ticks it on the page too.
 *
 * The screen is kept awake while this is open (the caller asks for the wake
 * lock). Motion is skipped for anyone who has asked their system for less.
 *
 * The last step carries a small, skippable "We made it" — or "How was it?"
 * for a meal opened from the plan, which rates that planned meal (see
 * CookLogProvider). Finish just leaves; nothing is recorded unless asked.
 */

const subscribeMotion = (onChange: () => void) => {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const motionOnServer = () => false;

/** How far a finger must travel sideways, in px, to count as a swipe. */
const SWIPE_MIN = 60;

export default function CookMode({
  show,
  recipeName,
  steps,
  units,
  step,
  onStep,
  onExit,
  ingredients,
  used,
  onToggleIngredient,
  amountsNote,
  timers,
  wakeLockActive,
}: {
  show: boolean;
  recipeName: string;
  /** As the recipe has them. */
  steps: string[];
  units: UnitSystem;
  step: number;
  onStep: (index: number) => void;
  onExit: () => void;
  /** Already scaled, and in `units`. */
  ingredients: string[];
  used: Set<number>;
  onToggleIngredient: (index: number) => void;
  /** "For 8, scaled from 6 · Converted to metric", when the amounts are. */
  amountsNote: string;
  timers: CookTimers;
  wakeLockActive: boolean;
}) {
  const reducedMotion = useSyncExternalStore(subscribeMotion, prefersReducedMotion, motionOnServer);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const cookLog = useCookLog();

  const count = steps.length;
  const index = Math.min(Math.max(step, 0), Math.max(count - 1, 0));
  const last = index === count - 1;
  const go = (delta: number) => {
    const next = index + delta;
    if (next >= 0 && next < count) onStep(next);
  };

  // ← and → step through the method. On the window rather than the Modal:
  // react-bootstrap doesn't put an onKeyDown prop on the element that has
  // focus, so the keys never arrived. The ref keeps one listener per opening
  // while it always sees the current step.
  const goRef = useRef(go);
  useLayoutEffect(() => {
    goRef.current = go;
  });
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Alt+← is the browser's Back
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "ArrowRight") goRef.current(1);
      else if (e.key === "ArrowLeft") goRef.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show]);

  function rate() {
    onExit();
    cookLog?.openForCook();
  }

  return (
    <Modal
      show={show}
      onHide={onExit}
      fullscreen
      animation={!reducedMotion}
      className="pickl-cook-mode"
      aria-label={`Cooking ${recipeName}`}
    >
      <div className="pickl-cook-head">
        <button type="button" className="btn btn-outline-secondary pickl-cook-btn" onClick={onExit}>
          <X size={18} className="me-1" aria-hidden="true" />
          Exit
        </button>
        <div className="pickl-cook-title">
          <div className="text-truncate fw-semibold">{recipeName}</div>
          <div className="small text-body-secondary" aria-live="polite">
            Step {index + 1} of {count}
            {wakeLockActive && <span> · screen stays on</span>}
          </div>
        </div>
        <button
          type="button"
          className={`btn pickl-cook-btn ${drawerOpen ? "btn-secondary" : "btn-outline-secondary"}`}
          onClick={() => setDrawerOpen((o) => !o)}
          aria-expanded={drawerOpen}
          aria-controls="pickl-cook-ingredients"
        >
          <List size={18} className="me-1" aria-hidden="true" />
          Ingredients
        </button>
      </div>

      <div
        className="pickl-cook-body"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const from = touch.current;
          const t = e.changedTouches[0];
          touch.current = null;
          if (!from || !t) return;
          const dx = t.clientX - from.x;
          const dy = t.clientY - from.y;
          // Mostly sideways, and far enough: a scroll down a long step is not a swipe.
          if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
        }}
      >
        <div className="pickl-cook-progress" aria-hidden="true">
          <div style={{ width: `${((index + 1) / Math.max(count, 1)) * 100}%` }} />
        </div>
        <p className="pickl-cook-step" key={index}>
          <StepText stepIndex={index} text={steps[index] ?? ""} units={units} timers={timers} />
        </p>
        {last && cookLog && (
          <div className="pickl-cook-done">
            <span className="text-body-secondary">
              {cookLog.planEntryId ? "That's the last step. How did it turn out?" : "That's the last step."}
            </span>
            <button type="button" className="btn btn-outline-success pickl-cook-btn" onClick={rate}>
              {cookLog.planEntryId ? "How was it?" : "We made it"}
            </button>
          </div>
        )}
      </div>

      {drawerOpen && (
        <section id="pickl-cook-ingredients" className="pickl-cook-drawer" aria-label="Ingredients">
          <div className="d-flex align-items-baseline gap-2 mb-2">
            <h2 className="h5 mb-0">Ingredients</h2>
            <button type="button" className="btn btn-link ms-auto p-0" onClick={() => setDrawerOpen(false)}>
              Close
            </button>
          </div>
          {amountsNote && <p className="small text-body-secondary mb-2">{amountsNote}</p>}
          {ingredients.length === 0 ? (
            <p className="text-body-secondary mb-0">No ingredients listed.</p>
          ) : (
            ingredients.map((line, i) =>
              isIngredientHeading(line) ? (
                <p key={i} className="fw-semibold mt-3 mb-2">
                  {line}
                </p>
              ) : (
                <div className="form-check mb-2" key={i}>
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id={`cook-ingredient-${i}`}
                    checked={used.has(i)}
                    onChange={() => onToggleIngredient(i)}
                  />
                  <label
                    className={`form-check-label${used.has(i) ? " text-decoration-line-through text-body-secondary" : ""}`}
                    htmlFor={`cook-ingredient-${i}`}
                  >
                    {line}
                  </label>
                </div>
              )
            )
          )}
        </section>
      )}

      <CookTimerTray timers={timers} inCookMode />

      <div className="pickl-cook-foot">
        <button
          type="button"
          className="btn btn-outline-secondary pickl-cook-nav"
          onClick={() => go(-1)}
          disabled={index === 0}
        >
          <ChevronLeft size={22} aria-hidden="true" />
          Previous
        </button>
        {last ? (
          <button type="button" className="btn btn-success pickl-cook-nav" onClick={onExit}>
            Finish
          </button>
        ) : (
          <button type="button" className="btn btn-primary pickl-cook-nav" onClick={() => go(1)}>
            Next
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        )}
      </div>
    </Modal>
  );
}
