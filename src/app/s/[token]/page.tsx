import { cache, Fragment } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { clientIp, hit } from "@/lib/rateLimit";
import { findSharedRecipe } from "@/lib/recipeShare";
import { attachTagsToRecipe } from "@/lib/tags";
import { listRecipePhotos } from "@/lib/recipeImages";
import { splitIngredients } from "@/lib/ingredients";
import RecipePhotos from "@/components/recipes/RecipePhotos";
import RecipeCookingView from "@/components/recipes/RecipeCookingView";
import PicklMark from "@/components/brand/PicklMark";

/**
 * A recipe someone shared by public link: /s/<token>.
 *
 * Outside the (app) route group on purpose, so none of the signed-in shell
 * applies: no session, no sign-in redirect, no navigation, nothing from the
 * household around the recipe. The root layout still gives it the theme and
 * palette, so it looks like Pickl in the reader's light or dark mode.
 *
 * What it shows is a whitelist: the recipe's name, times, servings (with the
 * scaler), tags as plain words, photos, ingredients, method, notes and source.
 * Never whose recipe it is, which household, ratings, cook history, the plan
 * or any other recipe. The recipe's own id is not sent either; the token is
 * the only handle the page and its photo route use.
 *
 * An unknown token, a household with sharing turned off and a suspended
 * household all give the same plain 404 (see findSharedRecipe). Lookups are
 * rate-limited per address, so tokens can't be guessed at speed — not that
 * 192 random bits leave much to guess.
 */

/** Page views per address per minute. Plenty for people reading; little for a script guessing. */
const PAGE_LIMIT = 60;

type Lookup = { limited: true } | { limited: false; recipe: ReturnType<typeof findSharedRecipe> };

/**
 * One lookup per request, shared by the metadata and the page, so a view
 * counts once against the limit.
 */
const lookup = cache(async (token: string): Promise<Lookup> => {
  const ip = clientIp(await headers());
  if (!hit(`share-page:${ip}`, PAGE_LIMIT, 60_000).allowed) return { limited: true };
  return { limited: false, recipe: findSharedRecipe(token) };
});

export async function generateMetadata(props: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await props.params;
  const found = await lookup(token);
  const name = !found.limited && found.recipe ? found.recipe.name : null;
  return {
    title: name ? `${name} · Pickl` : "Pickl",
    // A shared link is for the people it was sent to, not for search engines.
    robots: { index: false, follow: false },
  };
}

export default async function SharedRecipePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const found = await lookup(token);

  if (found.limited) {
    return (
      <main className="container py-5" style={{ maxWidth: "40rem" }}>
        <h1 className="h4">Slow down a moment</h1>
        <p>Too many recipes were opened from here in the last minute. Try again shortly.</p>
      </main>
    );
  }
  const recipe = found.recipe;
  // A recipe always has a household by the time it can be shared (the lookup
  // matches it against the link's); the check is for the type.
  if (!recipe?.householdId) notFound();

  const tags = attachTagsToRecipe(recipe.householdId, recipe).tags;
  const photos = listRecipePhotos(recipe.id).map((p) => ({ id: p.id, width: p.width, height: p.height }));
  const totalMinutes =
    recipe.prepTimeMinutes != null && recipe.cookTimeMinutes != null
      ? recipe.prepTimeMinutes + recipe.cookTimeMinutes
      : null;
  const sourceIsLink = Boolean(recipe.sourceUrl && /^https?:\/\//i.test(recipe.sourceUrl));
  const facts = [
    recipe.prepTimeMinutes != null ? `${recipe.prepTimeMinutes} min prep` : null,
    recipe.cookTimeMinutes != null ? `${recipe.cookTimeMinutes} min cook` : null,
    totalMinutes != null ? `${totalMinutes} min total` : null,
  ].filter(Boolean);

  return (
    <main className="container py-4 pickl-share-page pickl-recipe-page" style={{ maxWidth: "60rem" }}>
      <RecipePhotos
        recipeId={token}
        recipeName={recipe.name}
        photos={photos}
        photoBase={`/api/share/${encodeURIComponent(token)}/images`}
      />

      <header className="pickl-recipe-header">
        <h1 className="pickl-recipe-title">{recipe.name}</h1>
        {facts.length > 0 && (
          <p className="pickl-recipe-meta">
            {facts.map((f) => (
              <Fragment key={f}>
                <span>{f}</span>{" "}
              </Fragment>
            ))}
          </p>
        )}
        {(tags.length > 0 || recipe.sourceUrl) && (
          <div className="pickl-recipe-tags">
            {tags.map((t) => (
              <span key={t} className="pickl-tag">
                {t}
              </span>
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

      {/* The same cooking view as in the app — servings, ticks, timers, cook
          mode — keyed to the link rather than the recipe, and with no "We made
          it", which belongs to the household. */}
      <RecipeCookingView
        recipeId={`shared-${token}`}
        recipeName={recipe.name}
        ingredients={splitIngredients(recipe.ingredients)}
        instructions={recipe.instructions}
        servings={recipe.servings}
      >
        {recipe.notes?.trim() && (
          <section className="pickl-recipe-notes" aria-labelledby="recipe-notes-heading">
            <h2 className="h5" id="recipe-notes-heading">
              Notes
            </h2>
            <p className="mb-0">{recipe.notes}</p>
          </section>
        )}
      </RecipeCookingView>

      <footer className="mt-5 pt-3 border-top small text-body-secondary d-flex align-items-center gap-2">
        <PicklMark size={16} />
        Shared from Pickl
      </footer>
    </main>
  );
}

/** "example.com" from a URL, or the URL itself if it won't parse. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
