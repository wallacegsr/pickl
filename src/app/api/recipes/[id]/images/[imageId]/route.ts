import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { findEditableRecipe, findReadableRecipe } from "@/lib/recipes";
import { deleteRecipePhoto, getRecipePhotoFile } from "@/lib/recipeImages";
import { photoResponse } from "@/lib/photoResponse";
import { logAuditEntry } from "@/lib/audit";

/**
 * One photo.
 *
 *   GET     the image itself, for an <img> on the recipe page. `?size=thumb`
 *           asks for the small copy, and gets the full image if there is
 *           none yet (see photoResponse for how that is cached).
 *   DELETE  removes it; needs the same permission as editing the recipe.
 */

interface Params {
  params: Promise<{ id: string; imageId: string }>;
}

export async function GET(req: NextRequest, props: Params) {
  const { id, imageId } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  const recipe = householdId ? findReadableRecipe(householdId, session.user.id, id) : undefined;
  const thumb = req.nextUrl.searchParams.get("size") === "thumb";
  const file = recipe ? getRecipePhotoFile(recipe.id, imageId, { thumb }) : undefined;
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return photoResponse(req, file);
}

export async function DELETE(_req: NextRequest, props: Params) {
  const { id, imageId } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const found = findEditableRecipe(session.user, householdId, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  if (!deleteRecipePhoto(found.recipe.id, imageId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  logAuditEntry({
    userId: session.user.id,
    action: "recipe_photo_delete",
    notes: `Removed a photo from "${found.recipe.name}"`,
  });

  return NextResponse.json({ message: "Deleted" });
}
