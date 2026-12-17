import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { hit } from "@/lib/rateLimit";
import { findSourceUrlDuplicate } from "@/lib/recipes";
import { importRecipeFromUrl, RecipeImportError } from "@/lib/recipeUrlImport";

/**
 * POST /api/recipes/import-url  { url }  →  { draft, photo?, duplicate? }
 *
 * Reads a recipe from a web page into a draft for the recipe form. Saves
 * nothing: the person checks the draft and saves it through the ordinary
 * POST /api/recipes, exactly as with a pasted recipe (see ../parse).
 *
 * Unlike the paste route this one is a real request to the outside world
 * made by the server, so it asks more of the caller: a household (the
 * duplicate check is household-scoped), a household that is not suspended
 * (import is the first step of a write, and a suspended household cannot
 * finish it), and a per-user rate limit, so an account cannot use Pickl as a
 * free page fetcher. Where the server may connect at all is decided in
 * src/lib/net/safeFetch.ts.
 *
 * `duplicate` is present when the household already has a recipe from this
 * address; `duplicate.recipe` names it only when this user can read it.
 */

/** Generous for one person importing a week's worth; tight for a script. */
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 10 * 60 * 1000;

const schema = z.object({
  url: z.string().trim().min(1, "Paste a link to a recipe first.").max(2048, "That link is too long."),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const householdId = householdScope(session.user);
  if (!householdId) {
    return NextResponse.json({ error: "This account is not part of a household." }, { status: 403 });
  }

  const suspended = suspensionError(householdId);
  if (suspended) {
    return NextResponse.json({ error: suspended.error }, { status: suspended.status });
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  // Counted after validation, so a typo in the box does not use up a try.
  const limit = hit(`recipe-import-url:${session.user.id}`, RATE_LIMIT, RATE_WINDOW_MS);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "That's a lot of imports in a row. Give it a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  let result;
  try {
    result = await importRecipeFromUrl(parsed.data.url);
  } catch (err) {
    if (err instanceof RecipeImportError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Recipe link import failed", err);
    return NextResponse.json(
      { error: "Something went wrong reading that page. Try pasting the recipe instead." },
      { status: 500 }
    );
  }

  const duplicate = findSourceUrlDuplicate(householdId, session.user.id, result.sourceUrls);

  return NextResponse.json({
    draft: result.draft,
    ...(result.photo ? { photo: result.photo } : {}),
    ...(duplicate.exists ? { duplicate: { recipe: duplicate.recipe } } : {}),
  });
}
