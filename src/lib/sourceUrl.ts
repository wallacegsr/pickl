/** Query parameters that only say how someone arrived, never which recipe. */
const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga|_gl)$/i;

/** The URL with tracking parameters and the fragment removed. */
export function cleanSourceUrl(url: URL): URL {
  const clean = new URL(url.href);
  for (const key of [...clean.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) clean.searchParams.delete(key);
  }
  clean.hash = "";
  return clean;
}

/**
 * Whether an address is one recipe's rather than a whole site's. People type
 * "https://www.seriouseats.com" as where a recipe came from, and two recipes
 * from there are not the same recipe.
 */
export function pointsAtOneRecipe(address: string): boolean {
  try {
    const url = new URL(address);
    return url.pathname.length > 1 || url.search.length > 1;
  } catch {
    return false;
  }
}
