import { and, eq, or } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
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
import { ChevronLeft, Lock } from "lucide-react";
import RecipeActions from "@/components/recipes/RecipeActions";
import RecipeCookingView from "@/components/recipes/RecipeCookingView";
import RecipePhotos from "@/components/recipes/RecipePhotos";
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

  // A public link is only for people who could change what it shows; see
  // RecipeActions for where each action appears.
  const sharingEnabled = editable && householdSharingEnabled(householdId);
  const shareLink = editable ? getShareLink(recipe.id) : null;

  // Per serving, so never scaled; only the figures the recipe has.
  const nutrition = [
    recipe.caloriesPerServing != null ? { value: `${recipe.caloriesPerServing}`, unit: "kcal" } : null,
    recipe.proteinGrams != null ? { value: `${recipe.proteinGrams} g`, unit: "protein" } : null,
    recipe.carbsGrams != null ? { value: `${recipe.carbsGrams} g`, unit: "carbs" } : null,
    recipe.fatGrams != null ? { value: `${recipe.fatGrams} g`, unit: "fat" } : null,
  ].filter((n) => n !== null);

  const meta = [
    parseRecipeMealTypes(recipe.mealType)
      .map((m) => MEAL_LABELS[m] ?? m)
      .join(", "),
    recipe.prepTimeMinutes != null ? `${recipe.prepTimeMinutes} min prep` : null,
    recipe.cookTimeMinutes != null ? `${recipe.cookTimeMinutes} min cook` : null,
    totalMinutes != null && recipe.prepTimeMinutes != null && recipe.cookTimeMinutes != null
      ? `${totalMinutes} min total`
      : null,
  ].filter(Boolean);
  const tagHref = (t: string) =>
    `/recipes?tag=${encodeURIComponent(t)}${recipe.visibility === "private" ? "&tab=mine" : ""}`;

  return (
    <CookLogProvider
      recipeId={recipe.id}
      recipeName={recipe.name}
      initialCooks={cooks}
      initialSummary={ratingSummary}
      planEntryId={planEntryId}
    >
      <article className="pickl-recipe-page">
        <div className="pickl-recipe-topline">
          <Link
            href={recipe.visibility === "private" ? "/recipes?tab=mine" : "/recipes"}
            className="pickl-recipe-back"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {recipe.visibility === "private" ? "Secret Stash" : "The House Jar"}
          </Link>
          <RecipeActions
            recipeId={recipe.id}
            recipeName={recipe.name}
            editable={editable}
            share={
              // While links are on; or to an admin, who is told where to turn
              // them on; or to withdraw one made before they were turned off.
              editable && (sharingEnabled || admin || shareLink !== null)
                ? { enabled: sharingEnabled, initialLink: shareLink, isAdmin: admin }
                : null
            }
            copyTarget={copyTarget}
          />
        </div>

        {/* The cover leads, when there is one: it's what tells you at a
            glance which recipe this is. Without one the title does. */}
        <RecipePhotos recipeId={recipe.id} recipeName={recipe.name} photos={listRecipePhotos(recipe.id)} />

        {/* Title, then one quiet line of facts with the household's rating in
            it, then the per-serving figures and the tags. Servings aren't here:
            they're a control, at the top of the ingredients they change. */}
        <header className="pickl-recipe-header">
          <h1 className="pickl-recipe-title">
            {recipe.name}
            {recipe.visibility === "private" && (
              <span className="pickl-recipe-private">
                <Lock size={12} aria-hidden="true" />
                Private
              </span>
            )}
          </h1>
          <p className="pickl-recipe-meta">
            {meta.map((m) => (
              <Fragment key={m}>
                <span>{m}</span>{" "}
              </Fragment>
            ))}
            <CookRatingSummary />
          </p>
          {nutrition.length > 0 && (
            <p className="pickl-recipe-nutrition">
              <span className="pickl-recipe-nutrition-label">Per serving</span>
              {nutrition.map((n) => (
                <span key={n.unit}>
                  <strong>{n.value}</strong> {n.unit}
                </span>
              ))}
            </p>
          )}
          {(withTags.tags.length > 0 || recipe.sourceUrl) && (
            <div className="pickl-recipe-tags">
              {withTags.tags.map((t) => (
                <Link key={t} href={tagHref(t)} className="pickl-tag" title={`More recipes tagged ${t}`}>
                  {t}
                </Link>
              ))}
              {recipe.sourceUrl &&
                (sourceIsLink ? (
                  <a
                    href={recipe.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pickl-recipe-source text-break"
                  >
                    {hostOf(recipe.sourceUrl)} ↗
                  </a>
                ) : (
                  <span className="pickl-recipe-source text-break">{recipe.sourceUrl}</span>
                ))}
            </div>
          )}
        </header>

        <RecipeCookingView
          recipeId={recipe.id}
          recipeName={recipe.name}
          ingredients={splitIngredients(recipe.ingredients)}
          instructions={recipe.instructions}
          servings={recipe.servings}
          actions={<WeMadeItButton />}
        >
          {/* Notes come before the cooking: on a scraped recipe they hold the
              description, calories per serving and the source site's rating,
              which are worth reading before deciding to cook it. */}
          {recipe.notes?.trim() && (
            <section className="pickl-recipe-notes" aria-labelledby="recipe-notes-heading">
              <h2 className="h5" id="recipe-notes-heading">
                Notes
              </h2>
              <p className="mb-0">{recipe.notes}</p>
            </section>
          )}
        </RecipeCookingView>

        <CookHistory />
      </article>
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
