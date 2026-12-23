/**
 * Alphabetical order for recipe and tag names, the one way it is done.
 *
 * `numeric` keeps "Chili 2" ahead of "Chili 10"; `base` sensitivity stops
 * capitalised names from sorting into their own block ahead of the lower-case
 * ones.
 *
 * One Intl.Collator, reused. `a.localeCompare(b, undefined, options)` builds a
 * new one for every single comparison, which made sorting a few thousand
 * recipes the slowest thing on the plan page.
 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export const compareNames: (a: string, b: string) => number = collator.compare;

/** For `.sort()` on anything with a name. */
export function byName(a: { name: string }, b: { name: string }): number {
  return collator.compare(a.name, b.name);
}
