import { getAppBaseUrl } from "@/lib/appUrl";

/**
 * Two checks made before a request reaches a page or a route; src/proxy.ts
 * applies them.
 */

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * Whether a request that changes something was sent by a page that isn't
 * Pickl's.
 *
 * The session cookie is SameSite=Lax, which already keeps other sites from
 * using it to write. But "site" there means the whole domain: on a home
 * server where Pickl is one of several apps under the same name, every other
 * app counts as the same site. This is per origin.
 *
 * Browsers say where a request came from in Sec-Fetch-Site, or over plain
 * HTTP only in Origin. One that sends neither isn't a browser, so there is no
 * one else's cookie for it to be using.
 */
export function isForeignWrite(method: string, headers: Headers): boolean {
  if (READS.has(method.toUpperCase())) return false;
  const site = headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = headers.get("origin");
  if (!origin) return false;
  const from = hostOf(origin);
  if (!from) return true; // "null": a sandboxed page, or one hiding itself
  // Behind a proxy that rewrites Host, only APP_BASE_URL knows the real one.
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return ![headers.get("host"), forwarded, hostOf(getAppBaseUrl())].includes(from);
}

export const FOREIGN_WRITE_ERROR =
  "Pickl refused this because it came from a different address. If this is your own Pickl, set APP_BASE_URL to the address you open it at.";

/**
 * What a page may load. Scripts are the point: only ones carrying this
 * response's nonce run, and what those load themselves, so markup that slips
 * into a recipe or an import can't bring a script with it.
 *
 * Styles stay open to inline ones. Bootstrap's components and the plan's grid
 * position things with style attributes, which can't carry a nonce.
 */
export function pagePolicy(nonce: string, { dev = false }: { dev?: boolean } = {}): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // blob: is a photo chosen but not uploaded yet; data: is Bootstrap's icons.
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}
