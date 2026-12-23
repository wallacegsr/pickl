/**
 * `fetch` for the browser's calls to Pickl's own API, with one difference: it
 * always resolves to a Response.
 *
 * Plain `fetch` throws when the request never gets an answer — no signal in
 * the supermarket, the server restarting. Nearly every handler here reads
 * `res.ok` and shows `data.error`, and none of that runs after a throw: a
 * spinner stayed on for good, a sheet could not be closed, and an optimistic
 * tick stayed ticked without having been saved. Answering with an ordinary
 * failed Response, whose body carries `{ error }` like the API's own, sends
 * those cases down the path each handler already has.
 *
 * Also here, because they are the same for every caller:
 *  - A time limit. A phone that has half a signal can leave a request hanging
 *    for minutes, which looks the same as the bug above. Uploads and anything
 *    else that is honestly slow pass a longer `timeoutMs`.
 *  - A 401 means the session ended (signed out elsewhere, password changed).
 *    The API says "Unauthorized"; a person needs to be told what to do.
 */

export const OFFLINE_MESSAGE = "Couldn't reach Pickl, so that wasn't saved. Check your connection and try again.";
export const OFFLINE_READ_MESSAGE = "Couldn't reach Pickl. Check your connection and try again.";
export const TIMEOUT_MESSAGE = "Pickl took too long to answer. Check your connection and try again.";
export const SIGNED_OUT_MESSAGE = "You've been signed out. Sign in again, then retry.";

/** Long enough for a slow phone, short enough that nobody gives up first. */
export const DEFAULT_TIMEOUT_MS = 20_000;

export interface ApiFetchInit extends RequestInit {
  /** How long to wait for an answer. Ignored when `signal` is given. */
  timeoutMs?: number;
}

/** Set on the Responses made up here, so a caller can tell "no answer" from "no". */
const UNREACHABLE_HEADER = "x-pickl-unreachable";

function failed(status: number, error: string, unreachable = false): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(unreachable ? { [UNREACHABLE_HEADER]: "1" } : {}),
    },
  });
}

/** Whether the request got no answer at all, rather than being refused. */
export function wasUnreachable(res: Response): boolean {
  return res.headers.has(UNREACHABLE_HEADER);
}

export async function apiFetch(input: string, init: ApiFetchInit = {}): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...rest } = init;
  const signal = rest.signal ?? AbortSignal.timeout(timeoutMs);
  const reading = !rest.method || rest.method.toUpperCase() === "GET";
  try {
    const res = await fetch(input, { ...rest, signal });
    if (res.status === 401) return failed(401, SIGNED_OUT_MESSAGE);
    return res;
  } catch (err) {
    // The caller cancelled it on purpose; that is not a failure to report.
    if (rest.signal?.aborted) throw err;
    const timedOut = err instanceof DOMException && err.name === "TimeoutError";
    return failed(
      timedOut ? 504 : 503,
      timedOut ? TIMEOUT_MESSAGE : reading ? OFFLINE_READ_MESSAGE : OFFLINE_MESSAGE,
      true
    );
  }
}

/** The error a failed Response carries, or `fallback` when it carries none. */
export async function errorFrom(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" && data.error ? data.error : fallback;
}
