import { NextRequest } from "next/server";
import { apiError, withApi } from "@/lib/api/v1";
import { findReadableRecipe } from "@/lib/recipes";
import { getRecipePhotoFile } from "@/lib/recipeImages";
import { photoResponse } from "@/lib/photoResponse";

/**
 * One recipe photo, for a token-holding client: the URLs listed under
 * `photos` in GET /api/v1/recipes/{id}. The same visibility rule as the recipe
 * itself, so a photo of someone else's Secret Stash recipe is "not found".
 * `?size=thumb` gives the small copy (about 320 px) where there is one, and
 * the full image where there is not.
 */
export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string; imageId: string }> }
) {
  const { id, imageId } = await props.params;
  return withApi(req, "read", (principal) => {
    const recipe = findReadableRecipe(principal.householdId, principal.user.id, id);
    const thumb = req.nextUrl.searchParams.get("size") === "thumb";
    const file = recipe ? getRecipePhotoFile(recipe.id, imageId, { thumb }) : undefined;
    if (!file) return apiError(404, "Photo not found.");
    return photoResponse(req, file);
  });
}
