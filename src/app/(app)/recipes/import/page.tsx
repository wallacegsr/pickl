import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { listVisibleTags } from "@/lib/tags";
import RecipeImport from "@/components/RecipeImport";

export const metadata = { title: "Import Recipes · Pickl" };

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/**
 * The first http(s) link in some shared text, or null.
 *
 * This page is the manifest's share target and where the Android app sends
 * a shared link. Browsers disagree about where the link goes: some fill
 * `url`, but Android's mostly put it in `text`, often after the page title
 * ("Easy chicken curry https://…"). Trailing punctuation is dropped, since a
 * link at the end of a sentence usually brings its full stop along.
 */
function firstHttpUrl(...candidates: string[]): string | null {
  for (const text of candidates) {
    const match = text.match(/https?:\/\/[^\s<>"']+/i);
    if (!match) continue;
    const trimmed = match[0].replace(/[).,;:!?\]]+$/, "");
    try {
      return new URL(trimmed).href;
    } catch {
      // not a usable URL; keep looking
    }
  }
  return null;
}

export default async function ImportRecipesPage(props: { searchParams: Promise<SearchParams> }) {
  const session = await auth();
  const params = await props.searchParams;

  // Same as the new-recipe page: which tags exist is a permission question,
  // answered server-side, and passed down for the autocomplete.
  const existingTags = session?.user
    ? listVisibleTags(session.user).map((t) => t.name)
    : [];

  // A share only ever PREFILLS. The link import it starts fetches and shows a
  // draft; nothing is saved until the person presses Save. Shared text with
  // no link in it (a recipe copied out of a notes app, say) lands in Paste.
  const text = first(params.text).slice(0, 50_000);
  const sharedUrl = firstHttpUrl(first(params.url), text, first(params.title));
  const sharedText = !sharedUrl && text.trim() ? text : null;

  return (
    <div>
      <h2 className="mb-1">Import Recipes</h2>
      <p className="text-muted mb-4">
        Bring recipes in from somewhere else — a link to a recipe page, one
        pasted by hand, or a whole file at once.
      </p>
      <RecipeImport
        isAdmin={isAdmin(session?.user)}
        existingTags={existingTags}
        sharedUrl={sharedUrl}
        sharedText={sharedText}
      />
    </div>
  );
}
