import { apiFetch, errorFrom, wasUnreachable } from "@/lib/apiFetch";
import { newId } from "@/lib/newId";
import {
  claimShopping,
  forgetSavedLists,
  forgetShopping,
  QUEUE_KEY,
  readQueue,
  updateSavedLists,
  writeQueue,
  type QueuedChange,
} from "@/lib/savedShopping";
import {
  applyChanges,
  MAX_CHANGES_PER_REQUEST,
  overrides,
  sameOwner,
  type ChangeResult,
  type ListOwner,
  type ShoppingChange,
} from "@/lib/shoppingChanges";
import { showToast } from "@/lib/toast";

/**
 * Every change made to a shopping list in this browser, on its way to the
 * server.
 *
 * A change is laid over the list the moment it is made and sent straight
 * after. With no signal it waits, here and on the device, and goes when there
 * is one: on whatever page that happens, or the next time Pickl is opened. A
 * list keeps drawing it on top until it has a copy from the server that was
 * asked for after the change was saved (see useShoppingList), so nothing you
 * tick flickers back while the answer is on its way.
 *
 * Sending twice is harmless and the server lets later changes stand (see
 * applyShoppingChanges), so there is no attempt to be clever about whether a
 * request that got no answer arrived.
 *
 * A module store rather than a context: it outlives every page that shows a
 * list, and pages that don't still send what is waiting.
 */

/** "unreachable" is no signal and a server that is down alike: neither can be told apart, or need be. */
export type Link = "ok" | "unreachable" | "signed-out";

export interface OutboxState {
  /** Whose changes these are; null until the page has said. */
  account: string | null;
  /** Waiting ones, and those saved since this page was opened, in the order they were made. */
  changes: readonly QueuedChange[];
  link: Link;
  /** Date.now() when the server was last reached again after not being. */
  backAt: number | null;
  /** Goes up when a list on screen is known to be out of date. */
  stale: number;
}

const EMPTY: OutboxState = { account: null, changes: [], link: "ok", backAt: null, stale: 0 };
/** How many saved ones to remember: an open page's worth, not a day's. */
const MAX_REMEMBERED = 500;
const RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
/** A request that outlives its page may carry 64 KB; this leaves room for accents. */
const KEEPALIVE_CHARS = 20_000;

let state = EMPTY;
let sending = false;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let listening = false;
const listeners = new Set<() => void>();

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function outboxState(): OutboxState {
  return state;
}
/** The server has none, and neither does the first client render. */
export function serverOutboxState(): OutboxState {
  return EMPTY;
}

const waiting = (c: QueuedChange) => c.savedAt === undefined;

export function hasUnsent(): boolean {
  return state.changes.some(waiting);
}

function update(next: Partial<OutboxState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function setChanges(changes: readonly QueuedChange[], more: Partial<OutboxState> = {}) {
  const saved = changes.filter((c) => !waiting(c));
  const forgotten = new Set(saved.slice(0, Math.max(0, saved.length - MAX_REMEMBERED)));
  const kept = forgotten.size > 0 ? changes.filter((c) => !forgotten.has(c)) : changes;
  if (state.account) writeQueue(state.account, kept.filter(waiting));
  update({ ...more, changes: kept });
}

/** Says who is signed in. Picks up what they left waiting, and sends it. */
export function openOutbox(account: string) {
  if (state.account !== account) {
    claimShopping(account);
    failures = 0;
    update({ ...EMPTY, link: state.link === "unreachable" ? "unreachable" : "ok", account, changes: readQueue(account) });
  } else if (state.link === "signed-out") {
    // And in again, without the page having been loaded afresh.
    update({ link: "ok" });
  }
  if (!listening) {
    listening = true;
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", () => void sendChanges());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void sendChanges();
    });
  }
  void sendChanges();
}

/** Another tab changed what is waiting: it made a change, or sent some of these. */
function onStorage(e: StorageEvent) {
  if (e.key !== QUEUE_KEY || !state.account) return;
  const stored = readQueue(state.account);
  const theirs = new Set(stored.map((c) => c.id));
  const ours = new Set(state.changes.map((c) => c.id));
  update({
    changes: [
      ...state.changes.map((c) => (waiting(c) && !theirs.has(c.id) ? { ...c, savedAt: performance.now() } : c)),
      ...stored.filter((c) => !ours.has(c.id)),
    ],
  });
}

/** Makes changes to a list: on screen now, on the server as soon as it can be. */
export function makeChanges(owner: ListOwner, changes: ShoppingChange[]) {
  if (changes.length === 0) return;
  const at = Date.now();
  const kept = state.changes.filter(
    (old) => !waiting(old) || !sameOwner(old.owner, owner) || !changes.some((c) => overrides(c, old.change))
  );
  setChanges([...kept, ...changes.map((change) => ({ id: newId(), owner, at, change }))]);
  void sendChanges();
}

/** Sends everything waiting, oldest first, until it is all there or there is no answer. */
export async function sendChanges(): Promise<void> {
  if (sending || !state.account || state.link === "signed-out") return;
  sending = true;
  clearTimeout(retry);
  try {
    for (;;) {
      const first = state.changes.find(waiting);
      if (!first) return;
      const batch = state.changes
        .filter((c) => waiting(c) && sameOwner(c.owner, first.owner))
        .slice(0, MAX_CHANGES_PER_REQUEST);
      if (!(await send(first.owner, batch))) return;
    }
  } finally {
    sending = false;
  }
}

/** Whether to go on and send the next: false when nobody is answering. */
async function send(owner: ListOwner, batch: QueuedChange[]): Promise<boolean> {
  const now = Date.now();
  const body = JSON.stringify({
    account: state.account,
    scope: owner.scope,
    userId: owner.userId || undefined,
    changes: batch.map((c) => ({ ...c.change, ageMs: Math.max(0, now - c.at) })),
  });
  const res = await apiFetch("/api/shopping-list/changes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    // Ticked, and straight back in the pocket: let it finish without the page.
    keepalive: body.length < KEEPALIVE_CHARS,
  });
  if (res.status === 401) {
    noteSignedOut();
    return false;
  }
  if (noAnswer(res)) {
    noteNoAnswer();
    return false;
  }
  const ids = new Set(batch.map((c) => c.id));
  if (!res.ok) {
    // Said no to all of it, and would again.
    setChanges(state.changes.filter((c) => !ids.has(c.id)), { stale: state.stale + 1 });
    showToast("error", await errorFrom(res, "Could not update the shopping list."));
    noteAnswer();
    return true;
  }
  const data = (await res.json().catch(() => null)) as { results?: ChangeResult[] } | null;
  if (!Array.isArray(data?.results) || data.results.length !== batch.length) {
    // Something in between answered instead: a sign-in page, a café's Wi-Fi.
    noteNoAnswer();
    return false;
  }

  const outcome = new Map(batch.map((c, n) => [c.id, data.results![n]!]));
  const saved = batch.filter((c) => outcome.get(c.id)!.status === "saved").map((c) => c.change);
  if (state.account && saved.length > 0) {
    updateSavedLists(state.account, owner, (list) => applyChanges(list, saved));
  }
  const savedAt = performance.now();
  setChanges(
    state.changes.flatMap((c) => {
      const result = outcome.get(c.id);
      if (!result) return [c];
      return result.status === "saved" ? [{ ...c, savedAt }] : [];
    }),
    // Not all as we thought: the list has moved on, so have another look.
    saved.length < batch.length ? { stale: state.stale + 1 } : {}
  );
  const refused = data.results.find((r) => r.status === "refused");
  if (refused?.status === "refused") showToast("error", refused.error);
  noteAnswer();
  return true;
}

/** Nobody answered, or the server couldn't: worth asking again, unlike a no. */
export function noAnswer(res: Response): boolean {
  return wasUnreachable(res) || res.status >= 500 || res.status === 408 || res.status === 429;
}

/** One lost request is a hiccup; two, or the phone saying so, is no connection. */
export function noteNoAnswer() {
  failures++;
  if (state.link === "ok" && (failures > 1 || navigator.onLine === false)) update({ link: "unreachable" });
  if (hasUnsent()) {
    clearTimeout(retry);
    retry = setTimeout(() => void sendChanges(), RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
  }
}

/** For a page that is only on screen because the one asked for couldn't be fetched. */
export function assumeUnreachable() {
  if (state.link === "ok") update({ link: "unreachable" });
}

export function noteAnswer() {
  failures = 0;
  if (state.link === "unreachable") update({ link: "ok", backAt: Date.now() });
  if (hasUnsent()) void sendChanges();
}

/**
 * The session is over, ended here or from somewhere else. The copies go, since
 * a phone that has been signed out shouldn't still open the list. Changes not
 * sent yet stay for when the same person signs in again.
 */
export function noteSignedOut() {
  forgetSavedLists();
  if (state.link !== "signed-out") update({ link: "signed-out" });
}

/** Before signing out: a last chance for what is waiting. */
export async function sendBeforeLeaving(patienceMs = 3_000): Promise<void> {
  void sendChanges();
  const until = Date.now() + patienceMs;
  while (hasUnsent() && state.link === "ok" && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Signed out: nothing of this account's stays on the device. */
export function closeOutbox() {
  clearTimeout(retry);
  forgetShopping();
  update(EMPTY);
}

/** The changes to an owner's lists that a copy asked for at `covers` may not have in it. */
export function changesSince(changes: readonly QueuedChange[], owner: ListOwner, covers: number): ShoppingChange[] {
  return changes
    .filter((c) => sameOwner(c.owner, owner) && (c.savedAt === undefined || c.savedAt > covers))
    .map((c) => c.change);
}
