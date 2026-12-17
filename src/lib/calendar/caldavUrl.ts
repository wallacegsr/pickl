import { bareHostname, resolvePublicAddresses, UnsafeHostError } from "@/lib/net/addressGuard";

/**
 * URL admission control for CalDAV.
 *
 * This is the first place in the codebase where a **user-supplied URL is
 * fetched by the server**, which makes SSRF a real and new risk: without
 * a guard, anyone with an account could point the "server URL" field at
 * `http://169.254.169.254/…` (cloud instance metadata) or at another
 * service on the Docker network and use Pickl as a confused deputy — with
 * the response body and status surfacing straight back into the UI's
 * error text.
 *
 * Three rules, applied to the URL the user typed AND independently to
 * every redirect hop (see `davFetch` in ./caldavClient):
 *
 *  1. **https only.** CalDAV authenticates with HTTP Basic, i.e. the
 *     user's app password in a header on every request. Over http:// that
 *     is plaintext on the wire, so http:// is rejected outright. The one
 *     exception is a loopback host in a non-production build (see
 *     `isDevLoopback`), which is what makes a local Radicale/Baikal
 *     instance testable without minting certificates. It cannot be
 *     switched on in the shipped Docker image, where NODE_ENV=production —
 *     and that is deliberate: it needs no env var precisely so there is no
 *     knob an operator can flip by mistake.
 *
 *  2. **No embedded credentials.** `https://user:pass@host/` would put the
 *     password into every log line and error message we produce.
 *
 *  3. **Public destinations only.** Every address the hostname resolves to
 *     must be a global-unicast address. Loopback, link-local (including
 *     169.254.0.0/16 and fe80::/10), RFC1918, CGNAT, IPv6 ULA, and
 *     IPv4-mapped IPv6 forms of all of the above are refused. DNS is
 *     resolved here and the result checked, so a hostname that *points* at
 *     10.0.0.5 is caught as surely as the literal. The address rules
 *     themselves live in src/lib/net/addressGuard.ts, shared with recipe
 *     import; rules 1 and 2 are CalDAV's own and stay here.
 *
 * Note the residual TOCTOU: we resolve, validate, then let `fetch` resolve
 * again. Closing that properly means pinning the socket to the validated
 * address (a custom agent/`lookup`), which undici does not expose through
 * `fetch`. The remaining attack needs control of a DNS server answering
 * with a public address and then a private one within the same second, to
 * reach a host on the app's own network with a request it cannot read the
 * response of unless it also controls that host. Documented rather than
 * silently ignored; the honest fix is a network policy on the container.
 * (Recipe import's src/lib/net/safeFetch.ts does pin, by using node:https
 * with a `lookup` hook instead of `fetch`; CalDAV could move onto it, but
 * that is a change to a working integration for another day.)
 */

export class CaldavUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CaldavUrlError";
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * True for a loopback host in a non-production build. The only case where
 * a plain-http CalDAV URL is accepted: nothing leaves the machine, so
 * there is no wire for the Basic credentials to leak onto.
 */
export function isDevLoopback(hostname: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Validates the *shape* of a CalDAV URL without touching the network.
 * Returns the normalized URL. Throws `CaldavUrlError` with a message meant
 * for the user.
 */
export function normalizeCaldavUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new CaldavUrlError("Enter your CalDAV server URL.");

  let url: URL;
  try {
    // Bare hostnames are common in these fields; assume https, never http.
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new CaldavUrlError("That doesn't look like a valid URL.");
  }

  if (url.username || url.password) {
    throw new CaldavUrlError(
      "Remove the username and password from the URL — enter them in the fields below instead."
    );
  }

  if (url.protocol === "http:") {
    if (!isDevLoopback(url.hostname)) {
      throw new CaldavUrlError(
        "CalDAV sends your password with every request, so the server URL must start with https://."
      );
    }
  } else if (url.protocol !== "https:") {
    throw new CaldavUrlError("The server URL must start with https://.");
  }

  if (!url.hostname) throw new CaldavUrlError("The server URL is missing a hostname.");
  url.hash = "";
  return url;
}

/**
 * Full check: shape, then where the hostname actually points. Async
 * because it resolves DNS. Every request in ./caldavClient goes through
 * this, including redirect targets.
 */
export async function assertCaldavUrlAllowed(url: URL): Promise<void> {
  // Re-run the shape rules; a redirect Location is untrusted input too.
  const normalized = normalizeCaldavUrl(url.toString());

  const hostname = bareHostname(normalized);

  // The dev loopback exception is the one place a private address is fine.
  if (isDevLoopback(normalized.hostname) || isDevLoopback(hostname)) return;

  try {
    await resolvePublicAddresses(hostname);
  } catch (err) {
    if (!(err instanceof UnsafeHostError)) throw err;
    // Worded exactly as before the address rules moved to the shared guard.
    switch (err.reason) {
      case "unresolvable":
        throw new CaldavUrlError(`Could not resolve "${hostname}" — check the server address.`);
      default:
        throw new CaldavUrlError(err.message);
    }
  }
}
