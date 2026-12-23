import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { recipes } from "@/db/schema";
import { auth } from "@/lib/auth";
import { canEditRecipe, householdScope, isAdmin } from "@/lib/permissions";
import RecipeForm from "@/components/RecipeForm";
import RecipeCopyButton from "@/components/recipes/RecipeCopyButton";
import { attachTagsToRecipe, listVisibleTags } from "@/lib/tags";
import { listRecipePhotos } from "@/lib/recipeImages";
import PhotoThumbBackfill from "@/components/recipes/PhotoThumbBackfill";

export const metadata = { title: "Edit recipe" };

export default async function EditRecipePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const session = await auth();
  const householdId = householdScope(session?.user);
  if (!householdId) notFound();

  // Household in the WHERE clause, not a check afterwards: another family's
  // shared recipe would pass canEditRecipe for an admin.
  const recipe = db
    .select()
    .from(recipes)
    .where(and(eq(recipes.id, params.id), eq(recipes.householdId, householdId)))
    .get();

  if (!recipe) {
    notFound();
  }

  if (!canEditRecipe(session?.user, recipe)) {
    notFound();
  }

  // Names only: the autocomplete has no use for usage counts, and
  // listVisibleTags is what decides which tags this user may see at all —
  // reimplementing that rule here could suggest a tag that exists only on
  // someone else's private recipe.
  const existingTags = session?.user
    ? listVisibleTags(session.user).map((t) => t.name)
    : [];

  // Where this recipe may be copied, by the same rule the list uses: a House
  // Jar recipe to your stash, your own stash recipe to the jar if you are an
  // admin. Only a hint for whether to show the button — the server re-checks.
  const admin = isAdmin(session?.user);
  const copyTarget =
    recipe.visibility === "shared"
      ? ("private" as const)
      : recipe.ownerUserId === session?.user?.id && admin
        ? ("shared" as const)
        : null;

  const photos = listRecipePhotos(recipe.id);

  return (
    <div>
      {/* Older and imported photos have no small copy; this makes them, out of sight. */}
      <PhotoThumbBackfill recipeId={recipe.id} photoIds={photos.filter((p) => !p.hasThumb).map((p) => p.id)} />
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <h2 className="mb-0">Edit Recipe</h2>
        {copyTarget && <RecipeCopyButton recipeId={params.id} target={copyTarget} />}
      </div>
      <RecipeForm
        recipe={attachTagsToRecipe(householdId, recipe)}
        recipeId={params.id}
        isAdmin={admin}
        existingTags={existingTags}
        photos={photos}
      />
    </div>
  );
}
