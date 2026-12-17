import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { findEditableRecipe } from "@/lib/recipes";
import { MAX_THUMB_BYTES, setRecipePhotoThumb } from "@/lib/recipeImages";
import { readBodyCapped } from "@/lib/requestBody";

/**
 * PUT the small copy of one photo. The body is the image file itself, as for
 * adding a photo; the browser makes it (the server has no image library), and
 * setRecipePhotoThumb checks it is a real, small image before storing it.
 *
 * Needs the same permission as editing the recipe. Sent right after a photo is
 * added, and again from the edit form for older photos that have none.
 *
 * Not written to the audit log: a thumbnail is a derivative of a photo whose
 * adding already was, and the edit form's backfill would otherwise fill the
 * log with an entry per old photo whenever someone opened it.
 */
export async function PUT(
  req: NextRequest,
  props: { params: Promise<{ id: string; imageId: string }> }
) {
  const { id, imageId } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const found = findEditableRecipe(session.user, householdId, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const body = await readBodyCapped(req, MAX_THUMB_BYTES);
  if (!body.ok) {
    return NextResponse.json({ error: `Thumbnails are limited to ${MAX_THUMB_BYTES / 1024} KB.` }, { status: 413 });
  }

  const stored = setRecipePhotoThumb(found.recipe.id, imageId, body.data);
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status });
  return NextResponse.json({ ok: true });
}
