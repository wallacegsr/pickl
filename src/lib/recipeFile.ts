/**
 * Pulls the recipe array out of a submitted payload.
 *
 * Accepts a bare array (what the scraper writes) or an object wrapping one
 * under `recipes` (what Pickl's own export writes, so the file can carry a
 * version alongside the data). Anything else is rejected by name, because
 * "Invalid input" on a file you just exported is a maddening message.
 */
export function readRecipeArray(
  body: unknown
): { ok: true; items: unknown[] } | { ok: false; error: string } {
  if (Array.isArray(body)) return { ok: true, items: body };

  if (body && typeof body === "object" && "recipes" in body) {
    const inner = (body as { recipes?: unknown }).recipes;
    if (Array.isArray(inner)) return { ok: true, items: inner };
    return { ok: false, error: 'The "recipes" property is not a list of recipes.' };
  }

  return {
    ok: false,
    error:
      "Expected a list of recipes, or an object with a \"recipes\" list — which is what Pickl's own export gives you.",
  };
}
