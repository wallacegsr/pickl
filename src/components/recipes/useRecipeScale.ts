"use client";

import { useSearchParams } from "next/navigation";
import { formatQuantity } from "@/lib/ingredientParse";

/**
 * How much of a recipe is being made, kept in the URL.
 *
 * `?serves=8` on a recipe that serves 6, or `?scale=2` on one that doesn't say
 * how many it serves. In the URL rather than in state so a reload keeps it, a
 * link sent to someone else opens at the same size, and the header's scaler,
 * the ingredients column and cook mode — three components far apart on the
 * page — agree without being wired together: each reads the same parameter.
 *
 * Changes go through history.replaceState, which Next's router picks up for
 * useSearchParams without a server round trip or a new history entry per tap.
 */

export const SERVES_PARAM = "serves";
export const SCALE_PARAM = "scale";

/** The multipliers offered for a recipe with no servings. */
export const SCALE_CHOICES = [0.5, 1, 2, 3] as const;

const MAX_SERVES = 200;
const MIN_SCALE = 0.25;
const MAX_SCALE = 12;

export interface RecipeScale {
  /** What the ingredient amounts are multiplied by. 1 when unscaled. */
  factor: number;
  /** The recipe's own servings, if it has them. */
  base: number | null;
  /** The servings being made, when the recipe has a base to scale from. */
  serves: number | null;
  /** The plain multiplier, for a recipe with no servings. */
  scale: number;
  scaled: boolean;
  setServes: (serves: number) => void;
  setScale: (scale: number) => void;
  reset: () => void;
}

/** Servings in halves: "serves 2½" is the most precision anyone means. */
function toHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

function readServes(raw: string | null): number | null {
  const n = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(n)) return null;
  const half = toHalf(n);
  return half >= 0.5 && half <= MAX_SERVES ? half : null;
}

function readScale(raw: string | null): number {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n >= MIN_SCALE && n <= MAX_SCALE ? n : 1;
}

/** Sets or clears one query parameter in place, keeping the rest (`cook`, say). */
export function writeParam(name: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

export function useRecipeScale(baseServings: number | null | undefined): RecipeScale {
  const params = useSearchParams();
  const base = baseServings && baseServings > 0 ? baseServings : null;

  if (base !== null) {
    const serves = readServes(params.get(SERVES_PARAM)) ?? base;
    const setServes = (next: number) => {
      const clean = Math.min(MAX_SERVES, Math.max(0.5, toHalf(next)));
      writeParam(SERVES_PARAM, clean === base ? null : String(clean));
    };
    return {
      factor: serves / base,
      base,
      serves,
      scale: 1,
      scaled: serves !== base,
      setServes,
      setScale: (scale) => setServes(base * scale),
      reset: () => writeParam(SERVES_PARAM, null),
    };
  }

  const scale = readScale(params.get(SCALE_PARAM));
  return {
    factor: scale,
    base: null,
    serves: null,
    scale,
    scaled: scale !== 1,
    setServes: () => undefined,
    setScale: (next) => writeParam(SCALE_PARAM, next === 1 ? null : String(next)),
    reset: () => writeParam(SCALE_PARAM, null),
  };
}

/** "8", "2½" — servings as the page writes them. */
export function formatServes(n: number): string {
  return formatQuantity(n);
}

/** "×½", "×2" — a multiplier as a label. */
export function formatFactor(n: number): string {
  return `×${formatQuantity(n)}`;
}
