"use client";

import { useId } from "react";
import { Minus, Plus } from "lucide-react";
import { formatFactor, formatServes, SCALE_CHOICES, useRecipeScale } from "./useRecipeScale";

/**
 * "Serves − 6 +" with quick ×½ and ×2, or, for a recipe that doesn't say how
 * many it serves, a plain ×½ ×1 ×2 ×3. The ingredients (on the page and in
 * cook mode) follow it; see useRecipeScale for how they stay in step.
 *
 * Only the control: "Scaled from 4 · Reset" is said once, under it, by the
 * ingredients column (RecipeCookingView), which also covers the plain
 * multiplier.
 *
 * Plain Bootstrap classes rather than react-bootstrap, so the public share
 * page can use it without the signed-in app's providers.
 */
export default function ServingsScaler({ servings }: { servings: number | null }) {
  const s = useRecipeScale(servings);
  const labelId = useId();

  if (s.base === null) {
    return (
      <div className="pickl-scaler">
        <span className="pickl-scaler-label" id={labelId}>
          Amounts
        </span>
        <div className="btn-group btn-group-sm pickl-segmented" role="group" aria-labelledby={labelId}>
          {SCALE_CHOICES.map((n) => (
            <button
              key={n}
              type="button"
              className={`btn ${s.scale === n ? "btn-secondary" : "btn-outline-secondary"}`}
              aria-pressed={s.scale === n}
              onClick={() => s.setScale(n)}
            >
              {formatFactor(n)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const serves = s.serves ?? s.base;
  return (
    <div className="pickl-scaler">
      <div className="pickl-stepper" role="group" aria-label="Servings">
        <span className="pickl-scaler-label">Serves</span>
        <span className="pickl-stepper-track">
          <button
            type="button"
            className="pickl-stepper-btn"
            onClick={() => s.setServes(serves - 1)}
            disabled={serves - 1 < 0.5}
            aria-label="Fewer servings"
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <output className="pickl-scaler-value" aria-live="polite" aria-label={`Serves ${formatServes(serves)}`}>
            {formatServes(serves)}
          </output>
          <button
            type="button"
            className="pickl-stepper-btn"
            onClick={() => s.setServes(serves + 1)}
            aria-label="More servings"
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="btn-group btn-group-sm pickl-segmented" role="group" aria-label="Quick scale">
        <button
          type="button"
          className={`btn ${serves === s.base / 2 ? "btn-secondary" : "btn-outline-secondary"}`}
          aria-pressed={serves === s.base / 2}
          onClick={() => s.setServes(s.base! / 2)}
          title={`Halve it: serves ${formatServes(s.base / 2)}`}
        >
          ×½
        </button>
        <button
          type="button"
          className={`btn ${serves === s.base * 2 ? "btn-secondary" : "btn-outline-secondary"}`}
          aria-pressed={serves === s.base * 2}
          onClick={() => s.setServes(s.base! * 2)}
          title={`Double it: serves ${formatServes(s.base * 2)}`}
        >
          ×2
        </button>
      </div>
    </div>
  );
}
