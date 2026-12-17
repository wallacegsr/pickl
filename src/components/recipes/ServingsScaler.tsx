"use client";

import { useId } from "react";
import { Minus, Plus } from "lucide-react";
import { formatFactor, formatServes, SCALE_CHOICES, useRecipeScale } from "./useRecipeScale";

/**
 * "Serves − 6 +" with quick ×½ and ×2, or, for a recipe that doesn't say how
 * many it serves, a plain ×½ ×1 ×2 ×3. The ingredients (on the page and in
 * cook mode) follow it; see useRecipeScale for how they stay in step.
 *
 * Plain Bootstrap classes rather than react-bootstrap, so the public share
 * page can use it without the signed-in app's providers.
 */
export default function ServingsScaler({ servings }: { servings: number | null }) {
  const s = useRecipeScale(servings);
  const labelId = useId();

  if (s.base === null) {
    return (
      <div className="pickl-scaler d-inline-flex align-items-center gap-2 flex-wrap">
        <span className="text-body-secondary small" id={labelId}>
          Amounts
        </span>
        <div className="btn-group btn-group-sm" role="group" aria-labelledby={labelId}>
          {SCALE_CHOICES.map((n) => (
            <button
              key={n}
              type="button"
              className={`btn ${s.scale === n ? "btn-primary" : "btn-outline-secondary"}`}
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
    <div className="pickl-scaler d-inline-flex align-items-center gap-2 flex-wrap">
      <div className="d-inline-flex align-items-center" role="group" aria-label="Servings">
        <span className="text-body-secondary me-1">Serves</span>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary pickl-scaler-step"
          onClick={() => s.setServes(serves - 1)}
          disabled={serves - 1 < 0.5}
          aria-label="Fewer servings"
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <output className="pickl-scaler-value fw-semibold" aria-live="polite" aria-label={`Serves ${formatServes(serves)}`}>
          {formatServes(serves)}
        </output>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary pickl-scaler-step"
          onClick={() => s.setServes(serves + 1)}
          aria-label="More servings"
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="btn-group btn-group-sm" role="group" aria-label="Quick scale">
        <button
          type="button"
          className={`btn ${serves === s.base / 2 ? "btn-primary" : "btn-outline-secondary"}`}
          aria-pressed={serves === s.base / 2}
          onClick={() => s.setServes(s.base! / 2)}
          title={`Halve it: serves ${formatServes(s.base / 2)}`}
        >
          ×½
        </button>
        <button
          type="button"
          className={`btn ${serves === s.base * 2 ? "btn-primary" : "btn-outline-secondary"}`}
          aria-pressed={serves === s.base * 2}
          onClick={() => s.setServes(s.base! * 2)}
          title={`Double it: serves ${formatServes(s.base * 2)}`}
        >
          ×2
        </button>
      </div>
      {s.scaled && (
        <span className="small text-body-secondary">
          Scaled from {formatServes(s.base)}
          <button type="button" className="btn btn-link btn-sm p-0 ms-2 align-baseline" onClick={s.reset}>
            Reset
          </button>
        </span>
      )}
    </div>
  );
}
