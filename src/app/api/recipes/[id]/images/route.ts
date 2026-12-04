import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { findEditableRecipe, findReadableRecipe } from "@/lib/recipes";
import { addRecipePhoto, listRecipePhotos, reorderRecipePhotos } from "@/lib/recipeImages";
import { MAX_IMAGE_BYTES } from "@/lib/imageFile";
import { logAuditEntry } from "@/lib/audit";
import { readBodyCapped } from "@/lib/requestBody";

/**
 * A recipe's photos.
 *
 *   GET   the photos, cover first: ids and sizes, never bytes.
 *   POST  adds one photo. The body is the image file itself, not JSON or a
 *         form, so nothing is base64-inflated on the way.
 *   PUT   { order: [id, …] } puts the photos in that order; the first is the
 *         cover.
 *
 * Reading follows the recipe: anyone who can see it can see its photos.
 * Changing them follows editing it.
 */

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, props: Params) {
  const { id } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  const recipe = householdId ? findReadableRecipe(householdId, session.user.id, id) : undefined;
  if (!recipe) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ photos: listRecipePhotos(recipe.id) });
}

export async function POST(req: NextRequest, props: Params) {
  const { id } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const found = findEditableRecipe(session.user, householdId, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const body = await readBodyCapped(req, MAX_IMAGE_BYTES);
  if (!body.ok) {
    return NextResponse.json(
      { error: `Photos are limited to ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` },
      { status: 413 }
    );
  }

  const added = addRecipePhoto(found.recipe.id, body.data, session.user.id);
  if (!added.ok) return NextResponse.json({ error: added.error }, { status: added.status });

  logAuditEntry({
    userId: session.user.id,
    action: "recipe_photo_add",
    notes: `Added a photo to "${found.recipe.name}"`,
  });

  return NextResponse.json({ photo: added.photo }, { status: 201 });
}

const orderSchema = z.object({ order: z.array(z.string().min(1)).max(100) });

export async function PUT(req: NextRequest, props: Params) {
  const { id } = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const found = findEditableRecipe(session.user, householdId, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const parsed = orderSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const result = reorderRecipePhotos(found.recipe.id, parsed.data.order);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  return NextResponse.json({ photos: listRecipePhotos(found.recipe.id) });
}
