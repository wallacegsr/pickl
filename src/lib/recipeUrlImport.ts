import { inspectImage, MAX_IMAGE_BYTES } from "@/lib/imageFile";
import { normalizePublicUrl, safeFetch, SafeFetchError, type SafeFetchOptions } from "@/lib/net/safeFetch";
import { extractRecipe, type UrlRecipeDraft } from "@/lib/recipeSchemaOrg";

/**
 * Link import: fetch a recipe page, read its recipe, fetch its photo.
 *
 * Saves nothing. Like pasting, the result is a draft for the recipe form,
 * checked by the person and saved through the ordinary POST /api/recipes —
 * one write path, and the only reviewer who knows what the recipe says gets
 * to correct a misread before it is stored.
 *
 * Every byte comes in through src/lib/net/safeFetch.ts, which is where the
 * SSRF rules live (public addresses only, re-checked per redirect, pinned
 * connections, size and time caps). This file only decides what to ask for
 * and how to word a failure.
 */

/** A recipe page is HTML; a few MB covers the heaviest ones with room to spare. */
const PAGE_MAX_BYTES = 5 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 10_000;
/** The photo has its own, shorter budget: a slow image never fails the import. */
const PHOTO_TIMEOUT_MS = 8_000;
/** Image candidates tried before giving up on a photo. */
const PHOTO_ATTEMPTS = 2;

const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

/** Query parameters that only say how someone arrived, never which recipe. */
const TRACKING_PARAM = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga|_gl)$/i;

export class RecipeImportError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "RecipeImportError";
    this.status = status;
  }
}

export interface ImportedPhoto {
  /** `data:image/…;base64,…` — already checked and stripped by inspectImage. */
  dataUrl: string;
  width: number;
  height: number;
}

export interface UrlImportResult {
  draft: UrlRecipeDraft;
  photo: ImportedPhoto | null;
  /**
   * Every spelling of this page's address worth checking for a duplicate:
   * as given, without tracking parameters, and where redirects landed.
   */
  sourceUrls: string[];
}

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
 * The page's text in its own encoding: the Content-Type charset, else a
 * `<meta charset>` near the top, else UTF-8. Most recipe sites are UTF-8;
 * the rest are mostly windows-1252, whose "½" and "°" turn to junk if read
 * as anything else.
 */
function decodeHtml(body: Buffer, headerCharset: string | null): string {
  const head = body.subarray(0, 4096).toString("latin1");
  const meta =
    head.match(/<meta[^>]+charset\s*=\s*["']?\s*([a-z0-9_.:-]+)/i)?.[1] ?? null;
  for (const label of [headerCharset, meta, "utf-8"]) {
    if (!label) continue;
    try {
      return new TextDecoder(label.toLowerCase()).decode(body);
    } catch {
      // Unknown label; try the next.
    }
  }
  return body.toString("utf8");
}

/** A SafeFetchError, worded for someone trying to import a recipe. */
function pageError(err: SafeFetchError, url: URL): RecipeImportError {
  const host = url.hostname.replace(/^www\./, "");
  switch (err.code) {
    case "invalid_url":
    case "blocked":
      return new RecipeImportError(400, err.message);
    case "http_status":
      if (err.status === 404 || err.status === 410) {
        return new RecipeImportError(422, `${host} says that page doesn't exist (${err.status}). Check the link.`);
      }
      if (err.status === 401 || err.status === 403 || err.status === 429 || err.status === 451 || err.status === 503) {
        return new RecipeImportError(
          422,
          `${host} wouldn't let Pickl read that page — some sites block apps. Copy the recipe from your browser and use Paste instead.`
        );
      }
      return new RecipeImportError(502, `${host} answered with an error (${err.status}). Try again in a bit, or paste the recipe instead.`);
    case "bad_content_type":
      return new RecipeImportError(422, "That link isn't a web page Pickl can read. Link to the recipe page itself.");
    case "too_large":
      return new RecipeImportError(422, "That page is too big for Pickl to read. Paste the recipe instead.");
    case "too_many_redirects":
      return new RecipeImportError(422, "That link redirects too many times to follow.");
    case "timeout":
      return new RecipeImportError(504, `${host} took too long to answer. Try again, or paste the recipe instead.`);
    case "unresolvable":
    case "network":
    default:
      return new RecipeImportError(502, err.message);
  }
}

/**
 * The first candidate image that downloads and passes inspectImage, as a
 * data URL, or null. Never throws: a recipe without its photo is still a
 * recipe, so every failure here is quietly "no photo".
 */
async function fetchPhoto(
  candidates: string[],
  resolver: SafeFetchOptions["resolver"]
): Promise<ImportedPhoto | null> {
  for (const candidate of candidates.slice(0, PHOTO_ATTEMPTS)) {
    try {
      const res = await safeFetch(candidate, {
        accept: "image/webp,image/jpeg,image/png;q=0.9,image/*;q=0.5",
        // The bytes decide what it really is (inspectImage, next); this only
        // refuses something that does not even claim to be a picture.
        isAllowedContentType: (mime) => mime.startsWith("image/"),
        maxBytes: MAX_IMAGE_BYTES,
        timeoutMs: PHOTO_TIMEOUT_MS,
        resolver,
      });
      const checked = inspectImage(res.body);
      if (!checked.ok) continue;
      return {
        dataUrl: `data:${checked.type};base64,${checked.data.toString("base64")}`,
        width: checked.width,
        height: checked.height,
      };
    } catch {
      // Next candidate, or no photo.
    }
  }
  return null;
}

/**
 * Fetches `raw` and reads the recipe on it. Throws `RecipeImportError` with
 * an HTTP status and a message for the person.
 *
 * `resolver` replaces real DNS, for tests.
 */
export async function importRecipeFromUrl(
  raw: string,
  options: { resolver?: SafeFetchOptions["resolver"] } = {}
): Promise<UrlImportResult> {
  let requested: URL;
  try {
    requested = cleanSourceUrl(normalizePublicUrl(raw));
  } catch (err) {
    if (err instanceof SafeFetchError) throw new RecipeImportError(400, err.message);
    throw err;
  }

  let page;
  try {
    page = await safeFetch(requested, {
      accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
      isAllowedContentType: (mime) => HTML_TYPES.has(mime),
      maxBytes: PAGE_MAX_BYTES,
      timeoutMs: PAGE_TIMEOUT_MS,
      resolver: options.resolver,
    });
  } catch (err) {
    if (err instanceof SafeFetchError) throw pageError(err, requested);
    throw err;
  }

  // Where redirects landed, tidied, is the address worth keeping: a shared
  // short link or an http:// link that became https:// would otherwise be
  // stored in a form the same recipe, shared again, never matches.
  const landed = cleanSourceUrl(page.url);
  const extracted = extractRecipe(decodeHtml(page.body, page.charset), landed);
  if (!extracted) {
    throw new RecipeImportError(
      422,
      "Pickl couldn't find a recipe on that page. Copy the recipe from your browser and use Paste instead."
    );
  }

  const photo = await fetchPhoto(extracted.imageUrls, options.resolver);

  return {
    draft: extracted.draft,
    photo,
    sourceUrls: [...new Set([raw.trim(), requested.href, landed.href])],
  };
}
