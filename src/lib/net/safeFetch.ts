import http from "node:http";
import https from "node:https";
import type { LookupAddress } from "node:dns";
import type { IncomingMessage } from "node:http";
import zlib from "node:zlib";
import { bareHostname, resolvePublicAddresses, UnsafeHostError, type ResolvedAddress } from "./addressGuard";

/**
 * A GET for a URL a person handed us, safe to run from the server.
 *
 * Recipe import fetches whatever link someone pastes or shares, which makes
 * Pickl a potential confused deputy for anything on its own network — the
 * Docker network, the NAS's admin page, cloud instance metadata at
 * 169.254.169.254. Everything here exists to keep that door shut while still
 * reading an ordinary public web page:
 *
 *   - **http and https only**, no credentials in the URL, the usual web ports
 *     only (80, 443, 8080, 8443) so it cannot be used to poke at a public
 *     host's SSH or SMTP port either.
 *   - **Public addresses only**, by the shared rules in ./addressGuard,
 *     checked on the URL given AND on every redirect hop. Redirects are
 *     followed by hand (at most five), because an automatic redirect would
 *     happily take a public page's `Location: http://10.0.0.1/` at its word.
 *   - **The connection is pinned to the addresses that were checked.** This
 *     is the DNS-rebinding fix the CalDAV client could not have with `fetch`:
 *     here the request goes through node:http(s) with a `lookup` hook that
 *     answers with the already-validated addresses instead of asking DNS a
 *     second time. A resolver that says "public" to the check and "private"
 *     to the connect therefore gets nowhere — there is no second question.
 *     TLS still verifies the certificate against the hostname (SNI and
 *     verification use `host`, not the address).
 *   - **Bounded**: one deadline for the whole walk (redirects included), a
 *     byte cap counted on the *decompressed* body as it streams in (so a
 *     small gzip bomb cannot inflate past it), and a caller-supplied
 *     content-type allowlist checked before any body is read.
 *   - **Nothing of ours goes out**: no cookies, no auth, a generic user agent.
 *
 * No dependencies; node:http rather than undici because undici is not a
 * dependency of this app and Node's built-in `fetch` does not expose a
 * per-request `lookup`.
 */

export type SafeFetchErrorCode =
  | "invalid_url"
  | "blocked"
  | "unresolvable"
  | "too_many_redirects"
  | "http_status"
  | "bad_content_type"
  | "too_large"
  | "timeout"
  | "network";

/** A refusal or failure, with a message that can be shown to the person. */
export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  /** The upstream HTTP status, for `http_status`. */
  readonly status: number | null;
  constructor(code: SafeFetchErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
    this.status = status;
  }
}

export interface SafeFetchOptions {
  /** The Accept header. */
  accept: string;
  /** Decides on the response's MIME type (lower-cased, no parameters; "" if absent). */
  isAllowedContentType: (mime: string) => boolean;
  /** Largest body accepted, after decompression. */
  maxBytes: number;
  /** For the whole operation, every redirect hop included. */
  timeoutMs: number;
  maxRedirects?: number;
  /** Replaces real DNS. For tests only. */
  resolver?: (host: string) => Promise<Array<{ address: string; family: number }>>;
}

export interface SafeFetchResult {
  /** Where the request finally landed, after any redirects. */
  url: URL;
  status: number;
  /** The MIME type, lower-cased, without parameters. */
  contentType: string;
  /** The charset parameter of the Content-Type, if there was one. */
  charset: string | null;
  body: Buffer;
}

const DEFAULT_MAX_REDIRECTS = 5;
const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Deliberately generic. It names the software so a site operator reading
 * their logs knows what it is, and carries nothing about the household or
 * the server it runs on. "Mozilla/5.0 (compatible; …)" is the conventional
 * shape, and some recipe sites refuse a UA that lacks it.
 */
const USER_AGENT = "Mozilla/5.0 (compatible; PicklRecipeImport/1.0)";

/**
 * Shape rules for a URL to fetch, without touching the network. Bare
 * hostnames ("example.com/soup") get https://. Throws `SafeFetchError`.
 */
export function normalizePublicUrl(raw: string, base?: URL): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new SafeFetchError("invalid_url", "Paste a link to a recipe first.");

  let url: URL;
  try {
    url = base
      ? new URL(trimmed, base)
      : new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new SafeFetchError("invalid_url", "That doesn't look like a web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SafeFetchError("invalid_url", "Only http:// and https:// links can be imported.");
  }
  if (url.username || url.password) {
    throw new SafeFetchError("invalid_url", "Take the username and password out of the link.");
  }
  if (!url.hostname) throw new SafeFetchError("invalid_url", "That link is missing a website name.");
  if (!ALLOWED_PORTS.has(url.port)) {
    throw new SafeFetchError("blocked", "Pickl only fetches pages from ordinary web addresses.");
  }
  url.hash = "";
  return url;
}

/** `lookup` for node:http that answers with addresses already checked. */
function pinnedLookup(addresses: ResolvedAddress[]) {
  return (
    _hostname: string,
    options: { all?: boolean } | number | undefined,
    callback: (...args: unknown[]) => void
  ) => {
    // Node asks for `all` when happy-eyeballs (autoSelectFamily) is on, and
    // for a single address otherwise. Both get only what was validated.
    if (typeof options === "object" && options?.all) {
      callback(null, addresses.map((a) => ({ address: a.address, family: a.family })) as LookupAddress[]);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  };
}

function mimeOf(header: string | undefined): { mime: string; charset: string | null } {
  if (!header) return { mime: "", charset: null };
  const [type, ...params] = header.split(";");
  const charsetParam = params.map((p) => p.trim()).find((p) => /^charset=/i.test(p));
  const charset = charsetParam ? charsetParam.slice(8).trim().replace(/^["']|["']$/g, "") : null;
  return { mime: type.trim().toLowerCase(), charset: charset || null };
}

/** One request, no redirect handling: resolves once the headers are in. */
function requestOnce(url: URL, addresses: ResolvedAddress[], accept: string, signal: AbortSignal) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "GET",
        headers: {
          Accept: accept,
          "Accept-Encoding": "gzip, deflate, br",
          "Accept-Language": "en;q=0.9, *;q=0.5",
          "User-Agent": USER_AGENT,
        },
        // A fresh connection per request: a pooled socket from some earlier
        // lookup must never stand in for the one validated here.
        agent: false,
        lookup: pinnedLookup(addresses) as never,
        signal,
      },
      resolve
    );
    req.on("error", reject);
    req.end();
  });
}

/** Turns a transport error into something a person can act on. */
function describe(err: unknown, url: URL, signal: AbortSignal): SafeFetchError {
  // The deadline first: an abort surfaces as whichever of several stream
  // errors happens to fire first, and they all mean "too slow".
  if (signal.aborted) return new SafeFetchError("timeout", `${url.host} took too long to answer.`);
  if (err instanceof SafeFetchError) return err;
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return new SafeFetchError("unresolvable", `Couldn't find ${url.host}. Check the link.`);
    case "ECONNREFUSED":
      return new SafeFetchError("network", `${url.host} refused the connection.`);
    case "ECONNRESET":
      return new SafeFetchError("network", `${url.host} closed the connection.`);
    case "ETIMEDOUT":
      return new SafeFetchError("timeout", `${url.host} took too long to answer.`);
    case "CERT_HAS_EXPIRED":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
      return new SafeFetchError("network", `${url.host} has a security certificate Pickl can't trust.`);
    default:
      return new SafeFetchError("network", `Couldn't reach ${url.host}.`);
  }
}

/**
 * Reads a response body, decompressing as it goes and stopping the moment it
 * passes `maxBytes`. The cap is on what comes OUT of the decompressor.
 */
function readBody(res: IncomingMessage, maxBytes: number, host: string): Promise<Buffer> {
  const encoding = String(res.headers["content-encoding"] ?? "").trim().toLowerCase();
  let stream: NodeJS.ReadableStream = res;
  if (encoding === "gzip" || encoding === "x-gzip") stream = res.pipe(zlib.createGunzip());
  else if (encoding === "deflate") stream = res.pipe(zlib.createInflate());
  else if (encoding === "br") stream = res.pipe(zlib.createBrotliDecompress());

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const finish = (err: Error | null, body?: Buffer) => {
      if (done) return;
      done = true;
      if (err) {
        res.destroy();
        reject(err);
      } else resolve(body!);
    };
    stream.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        finish(new SafeFetchError("too_large", `That page from ${host} is too big to read.`));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => finish(null, Buffer.concat(chunks)));
    stream.on("error", (err) => finish(err as Error));
    res.on("error", (err) => finish(err));
    // A socket that closes before the message was complete. `complete` is
    // checked because, with a decompressor in between, the response can
    // close a moment before the decompressor's own "end".
    res.on("close", () => {
      if (!res.complete) finish(new SafeFetchError("network", `${host} stopped sending halfway.`));
    });
  });
}

/**
 * GETs `raw`, following up to `maxRedirects` redirects, each one re-checked.
 * Throws `SafeFetchError` for every refusal and failure.
 */
export async function safeFetch(raw: string | URL, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const signal = AbortSignal.timeout(options.timeoutMs);
  let url = normalizePublicUrl(raw.toString());

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let addresses: ResolvedAddress[];
    try {
      addresses = await resolvePublicAddresses(bareHostname(url), options.resolver);
    } catch (err) {
      if (err instanceof UnsafeHostError) {
        throw err.reason === "unresolvable" || err.reason === "no-addresses"
          ? new SafeFetchError("unresolvable", `Couldn't find ${err.hostname}. Check the link.`)
          : new SafeFetchError(
              "blocked",
              hop === 0
                ? "That link points at a private or internal network address, which Pickl won't fetch."
                : "That page redirected to a private or internal network address, which Pickl won't follow."
            );
      }
      throw err;
    }
    if (signal.aborted) throw new SafeFetchError("timeout", `${url.host} took too long to answer.`);

    let res: IncomingMessage;
    try {
      res = await requestOnce(url, addresses, options.accept, signal);
    } catch (err) {
      throw describe(err, url, signal);
    }
    const status = res.statusCode ?? 0;

    if (REDIRECT_STATUSES.has(status)) {
      const location = res.headers.location;
      res.destroy();
      if (!location) {
        throw new SafeFetchError("network", `${url.host} sent a redirect with nowhere to go.`, status);
      }
      // A Location is untrusted input: the same shape rules, then (at the top
      // of the loop) the same address rules, as the link that was pasted.
      url = normalizePublicUrl(location, url);
      continue;
    }

    if (status < 200 || status >= 300) {
      res.destroy();
      throw new SafeFetchError("http_status", `${url.host} answered with an error (${status}).`, status);
    }

    const { mime, charset } = mimeOf(res.headers["content-type"]);
    if (!options.isAllowedContentType(mime)) {
      res.destroy();
      throw new SafeFetchError("bad_content_type", `That link isn't the kind of file Pickl can read (${mime || "unknown type"}).`);
    }
    const declared = Number(res.headers["content-length"] ?? "0");
    if (declared > options.maxBytes) {
      res.destroy();
      throw new SafeFetchError("too_large", `That page from ${url.host} is too big to read.`);
    }

    try {
      const body = await readBody(res, options.maxBytes, url.host);
      return { url, status, contentType: mime, charset, body };
    } catch (err) {
      throw describe(err, url, signal);
    }
  }

  throw new SafeFetchError("too_many_redirects", "That link redirected too many times.");
}
