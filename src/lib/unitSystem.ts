/**
 * Which units someone wants a recipe's amounts in: as the recipe has them, or
 * all metric, or all imperial. Theirs alone (users.units), set under
 * Preferences → Appearance, and changeable on a recipe's page for that visit.
 *
 * Only what is shown changes. Recipes are stored as they were written, and
 * the converting is in src/lib/measures.ts.
 */
export const UNIT_SYSTEMS = ["original", "metric", "imperial"] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

export const UNIT_SYSTEM_LABELS: Record<UnitSystem, string> = {
  original: "As written",
  metric: "Metric",
  imperial: "Imperial",
};

export function isUnitSystem(value: unknown): value is UnitSystem {
  return UNIT_SYSTEMS.includes(value as UnitSystem);
}
