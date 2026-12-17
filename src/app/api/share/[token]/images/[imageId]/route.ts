import { NextRequest, NextResponse } from "next/server";
import { clientIp, hit } from "@/lib/rateLimit";
import { findSharedRecipe } from "@/lib/recipeShare";
import { getRecipePhotoFile } from "@/lib/recipeImages";
import { photoResponse } from "@/lib/photoResponse";

/**
 * A photo of a publicly shared recipe, for the /s/<token> page. No session:
 * the token is the permission, and it reaches only the photos of its own
 * recipe — the photo id is looked up under the recipe the token opens, so an
 * id from any other recipe is "not found". `?size=thumb` as on the signed-in
 * route.
 *
 * Rate-limited per address with a bigger allowance than the page itself, since
 * one page view asks for every photo on it. A wrong token and a link that has
 * been switched off both answer the same plain 404.
 */

/** Photo requests per address per minute. A page has at most 12 photos and their thumbnails. */
const PHOTO_LIMIT = 240;

export async function GET(req: NextRequest, props: { params: Promise<{ token: string; imageId: string }> }) {
  const { token, imageId } = await props.params;
  const limited = hit(`share-photo:${clientIp(req.headers)}`, PHOTO_LIMIT, 60_000);
  if (!limited.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } }
    );
  }

  const recipe = findSharedRecipe(token);
  const thumb = req.nextUrl.searchParams.get("size") === "thumb";
  const file = recipe ? getRecipePhotoFile(recipe.id, imageId, { thumb }) : undefined;
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return photoResponse(req, file);
}
