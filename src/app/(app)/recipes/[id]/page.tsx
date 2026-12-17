import { and, eq, or } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { parseRecipeMealTypes, planEntries, recipes } from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  canAccessPrivateCalendar,
  canEditRecipe,
  householdScope,
  isAdmin,
  type SessionUser,
} from "@/lib/permissions";
import { viewerToday } from "@/lib/viewerToday";
import { attachTagsToRecipe } from "@/lib/tags";
import { splitIngredients } from "@/lib/ingredients";
import RecipeCopyButton from "@/components/recipes/RecipeCopyButton";
import RecipeCookingView from "@/components/recipes/RecipeCookingView";
import RecipePhotos from "@/components/recipes/RecipePhotos";
import RecipeShareSheet from "@/components/recipes/RecipeShareSheet";
import ServingsScaler from "@/components/recipes/ServingsScaler";
import { CookHistory, CookLogProvider, CookRatingSummary, WeMadeItButton } from "@/components/recipes/CookLog";
import { listRecipePhotos } from "@/lib/recipeImages";
import { listCooksForRecipe, ratingSummaries } from "@/lib/cookLog";
import { getShareLink, householdSharingEnabled } from "@/lib/recipeShare";

const MEAL_LABELS: Record<string, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  dessert: "Dessert",
  any: "Any meal",
};

export async function generateMetadata(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await auth();
  const recipe = session?.user ? findVisible(params.id, session.user) : undefined;
  return { title: recipe ? `${recipe.name} · Pickl` : "Recipe · Pickl" };
}

/**
 * The recipe itself, for cooking from: ingredients, the method, and the
 * details around them — opened from a recipe tile or the plan's quick look.
 *
 * Readable by anyone who can see the recipe on the Recipes page (the House
 * Jar, plus your own Secret Stash); editing stays behind the Edit button and
 * its own permission check. Anything else is a plain 404, so a private
 * recipe's existence isn't revealed by its id.
 *
 * `?serves=8` (or `?scale=2`) opens it scaled and `?cook=1` opens it in cook
 * mode; see useRecipeScale and RecipeCookingView. `&entry=<planEntryId>`
 * (from the Cook tab, for a planned meal) makes cook mode's closing "How was
 * it?" rate that meal on the plan; see rateableEntryId.
 */
export default async function RecipePage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ entry?: string | string[] }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user) notFound();
  const recipe = findVisible(params.id, session.user);
  if (!recipe) notFound();

  const householdId = householdScope(session.user)!;
  const withTags = attachTagsToRecipe(householdId, recipe);
  const admin = isAdmin(session.user);
  const editable = canEditRecipe(session.user, recipe);
  const copyTarget =
    recipe.visibility === "shared"
      ? ("private" as const)
      : recipe.ownerUserId === session.user.id && admin
        ? ("shared" as const)
        : null;

  const totalMinutes =
    recipe.prepTimeMinutes != null || recipe.cookTimeMinutes != null
      ? (recipe.prepTimeMinutes ?? 0) + (recipe.cookTimeMinutes ?? 0)
      : null;
  // Only real web links become links; anything else is shown as text.
  const sourceIsLink = Boolean(recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl));

  // "We made it": loaded here for the first paint, kept up to date client-side.
  const cooks = listCooksForRecipe(householdId, recipe.id, session.user.id);
  const ratingSummary = ratingSummaries(householdId, [recipe.id]).get(recipe.id) ?? null;
  const entryParam = typeof searchParams.entry === "string" ? searchParams.entry : null;
  const planEntryId = entryParam
    ? rateableEntryId(session.user, householdId, recipe.id, entryParam, await viewerToday())
    : null;

  // A public link is only for people who could change what it shows.
  const sharingEnabled = editable && householdSharingEnabled(householdId);
  const shareLink = editable ? getShareLink(recipe.id) : null;

  // Per serving, so never scaled; only the figures the recipe has.
  const nutrition = [
    recipe.caloriesPerServing != null ? `${recipe.caloriesPerServing} kcal` : null,
    recipe.proteinGrams != null ? `${recipe.proteinGrams} g protein` : null,
    recipe.carbsGrams != null ? `${recipe.carbsGrams} g carbs` : null,
    recipe.fatGrams != null ? `${recipe.fatGrams} g fat` : null,
  ].filter(Boolean);

  return (
    <CookLogProvider
      recipeId={recipe.id}
      recipeName={recipe.name}
      initialCooks={cooks}
      initialSummary={ratingSummary}
      planEntryId={planEntryId}
    >
      <div style={{ maxWidth: "56rem" }}>
        <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
          <Link href={recipe.visibility === "private" ? "/recipes?tab=mine" : "/recipes"} className="small">
            ← {recipe.visibility === "private" ? "Secret Stash" : "The House Jar"}
          </Link>
          <div className="ms-auto d-flex flex-wrap gap-2">
            <WeMadeItButton />
            {editable && (
              <RecipeShareSheet
                recipeId={recipe.id}
                recipeName={recipe.name}
                enabled={sharingEnabled}
                initialLink={shareLink}
                isAdmin={admin}
              />
            )}
            {copyTarget && <RecipeCopyButton recipeId={recipe.id} target={copyTarget} />}
            {editable && (
              <Link href={`/recipes/${recipe.id}/edit`} className="btn btn-outline-primary">
                Edit
              </Link>
            )}
          </div>
        </div>

        <h2 className="mb-2 text-break">
          {recipe.name}
          {recipe.visibility === "private" && (
            <span className="text-body-secondary fs-6 ms-2">Private</span>
          )}
        </h2>

        {/* One quiet line of facts, then the tags as links. A row of badges and
            a row of labelled figures said the same things twice as loudly. The
            servings are a control rather than a fact now (ServingsScaler), and
            the household's rating sits beside them. */}
        <div className="d-flex flex-wrap align-items-center column-gap-3 row-gap-2 mb-2">
          <span className="text-body-secondary">
            {[
              parseRecipeMealTypes(recipe.mealType)
                .map((m) => MEAL_LABELS[m] ?? m)
                .join(", "),
              recipe.prepTimeMinutes != null ? `${recipe.prepTimeMinutes} min prep` : null,
              recipe.cookTimeMinutes != null ? `${recipe.cookTimeMinutes} min cook` : null,
              totalMinutes != null && recipe.prepTimeMinutes != null && recipe.cookTimeMinutes != null
                ? `${totalMinutes} min total`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <ServingsScaler servings={recipe.servings} />
          <CookRatingSummary />
        </div>

        {nutrition.length > 0 && (
          <p className="small text-body-secondary mb-2">Per serving: {nutrition.join(" · ")}</p>
        )}

        {(withTags.tags.length > 0 || recipe.sourceUrl) && (
          <p className="small mb-4">
            {withTags.tags.map((t, i) => (
              <span key={t}>
                {i > 0 && <span className="text-body-secondary"> · </span>}
                <Link
                  href={`/recipes?tag=${encodeURIComponent(t)}${recipe.visibility === "private" ? "&tab=mine" : ""}`}
                  title={`More recipes tagged ${t}`}
                >
                  {t}
                </Link>
              </span>
            ))}
            {recipe.sourceUrl && (
              <span>
                {withTags.tags.length > 0 && <span className="text-body-secondary"> · </span>}
                {sourceIsLink ? (
                  <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-break">
                    {hostOf(recipe.sourceUrl)} ↗
                  </a>
                ) : (
                  <span className="text-body-secondary">{recipe.sourceUrl}</span>
                )}
              </span>
            )}
          </p>
        )}

        {/* Notes come before the cooking: on a scraped recipe they hold the
            description, calories per serving and the source site's rating,
            which are worth reading before deciding to cook it. */}
        {recipe.notes?.trim() && (
          <section className="mb-4">
            <h3 className="h5">Notes</h3>
            <p className="mb-0" style={{ whiteSpace: "pre-wrap" }}>
              {recipe.notes}
            </p>
          </section>
        )}

        <RecipePhotos recipeId={recipe.id} recipeName={recipe.name} photos={listRecipePhotos(recipe.id)} />

        <RecipeCookingView
          recipeId={recipe.id}
          recipeName={recipe.name}
          ingredients={splitIngredients(recipe.ingredients)}
          instructions={recipe.instructions}
          servings={recipe.servings}
        />

        <CookHistory />
      </div>
    </CookLogProvider>
  );
}

/**
 * The planned meal named by `?entry=`, if this person could rate it as this
 * recipe today: in their household, on a calendar they can see, this recipe,
 * and not in the future. The same rule recordCook applies, checked up front so
 * that an entry that won't do (deleted, swapped for another recipe, someone
 * else's private plan, a stale link) quietly falls back to an ordinary "We
 * made it" rather than a sheet that fails when saved.
 */
function rateableEntryId(
  user: SessionUser,
  householdId: string,
  recipeId: string,
  entryId: string,
  today: string
): string | null {
  const entry = db
    .select()
    .from(planEntries)
    .where(and(eq(planEntries.id, entryId), eq(planEntries.householdId, householdId)))
    .get();
  if (!entry || entry.recipeId !== recipeId || entry.date > today) return null;
  const visible =
    entry.scope === "shared" || (entry.scope === "private" && canAccessPrivateCalendar(user, entry.userId));
  return visible ? entry.id : null;
}

/** "example.com" from a URL, or the URL itself if it won't parse. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * The recipe, if this person may read it: in their household, and either
 * shared or their own. The same rule as the Recipes page, in the WHERE clause.
 */
function findVisible(id: string, user: { id: string; householdId?: string | null }) {
  const householdId = householdScope(user as Parameters<typeof householdScope>[0]);
  if (!householdId) return undefined;
  return db
    .select()
    .from(recipes)
    .where(
      and(
        eq(recipes.id, id),
        eq(recipes.householdId, householdId),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, user.id))
      )
    )
    .get();
}
