"use client";

import { useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, errorFrom } from "@/lib/apiFetch";
import { showToast } from "@/lib/toast";
import { isUnitSystem, UNIT_SYSTEM_LABELS, UNIT_SYSTEMS, type UnitSystem } from "@/lib/unitSystem";
import { writeParam } from "./useRecipeScale";

/**
 * Which units a recipe is shown in: the reader's own, or for this visit any
 * other, as `?units=metric`. In the URL for the reasons its size is (see
 * useRecipeScale).
 */
export const UNITS_PARAM = "units";

export interface RecipeUnits {
  units: UnitSystem;
  setUnits: (units: UnitSystem) => void;
  /** Makes these units the reader's own. Null when they are, or when nobody is signed in. */
  keep: (() => void) | null;
  keeping: boolean;
}

/** `own` is the reader's setting, or null on a page that doesn't know who is reading. */
export function useRecipeUnits(own: UnitSystem | null): RecipeUnits {
  const router = useRouter();
  const [kept, setKept] = useState<UnitSystem | null>(null);
  const [keeping, setKeeping] = useState(false);
  const usual = kept ?? own ?? "original";
  const asked = useSearchParams().get(UNITS_PARAM);
  const units = isUnitSystem(asked) ? asked : usual;

  async function keep() {
    setKeeping(true);
    const res = await apiFetch("/api/preferences/units", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ units }),
    });
    setKeeping(false);
    if (!res.ok) {
      showToast("error", await errorFrom(res, "Couldn't save that."));
      return;
    }
    setKept(units);
    writeParam(UNITS_PARAM, null);
    showToast(
      "success",
      units === "original"
        ? "Recipes and shopping lists show amounts as written from now on."
        : `Recipes and shopping lists are in ${units} for you from now on.`
    );
    // The plan and the shopping list may be waiting, already drawn, in the old ones.
    router.refresh();
  }

  return {
    units,
    setUnits: (next) => writeParam(UNITS_PARAM, next === usual ? null : next),
    keep: own !== null && units !== usual ? () => void keep() : null,
    keeping,
  };
}

/** "Units [Metric]", in the ingredients' heading row. */
export function UnitsSelect({ units, setUnits }: Pick<RecipeUnits, "units" | "setUnits">) {
  const id = useId();
  return (
    <div className="pickl-units">
      <label className="pickl-scaler-label" htmlFor={id}>
        Units
      </label>
      <select
        id={id}
        className="form-select form-select-sm"
        value={units}
        onChange={(e) => setUnits(e.target.value as UnitSystem)}
      >
        {UNIT_SYSTEMS.map((system) => (
          <option key={system} value={system}>
            {UNIT_SYSTEM_LABELS[system]}
          </option>
        ))}
      </select>
    </div>
  );
}
