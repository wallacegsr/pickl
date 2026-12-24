"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/apiFetch";
import { forgetListsOf, saveList } from "@/lib/savedShopping";
import {
  applyChanges,
  type ListOwner,
  type ShoppingChange,
  type ShoppingListData,
  type ShoppingListDayData,
} from "@/lib/shoppingChanges";
import type { DateRange } from "@/lib/shoppingDates";
import type { UnitSystem } from "@/lib/unitSystem";
import {
  changesSince,
  makeChanges,
  noAnswer,
  noteAnswer,
  noteNoAnswer,
  noteSignedOut,
  outboxState,
  serverOutboxState,
  subscribeOutbox,
  type Link,
} from "@/lib/shoppingOutbox";

/** How often a list on screen asks whether it has changed. */
const ASK_MS = 3_000;
/** And once nothing has happened for a while: a tablet on the kitchen wall. */
const ASK_IDLE_MS = 15_000;
const IDLE_AFTER_MS = 5 * 60_000;
const RETRY_MS = [1_500, 3_000, 5_000, 10_000];
/** Shorter than usual: half a signal is no signal to someone standing in an aisle. */
const PATIENCE_MS = 10_000;
/** How often an unchanged list's saved copy is told it is still right. */
const RESAVE_MS = 60_000;

/** The list as the server last gave it, before anything changed here is laid over it. */
interface Copy {
  data: ShoppingListData;
  /** The days it has, which for a saved copy may not be all of those wanted. */
  range: DateRange;
  /** Date.now() when the server last said so; null for the page's own render. */
  asOf: number | null;
  /** The server's name for it, to ask "still this?"; null when it isn't one the server would know. */
  version: string | null;
  /**
   * performance.now() when it was asked for. Changes saved after that may not
   * be in it. -1 for a page render, which Next can hand back from earlier.
   */
  covers: number;
  /** Goes up when the copy is replaced from outside, so an answer already on its way is known to be older. */
  epoch: number;
}

export interface ShoppingListState {
  data: ShoppingListData;
  /** The days the copy has. */
  range: DateRange;
  asOf: number | null;
  link: Link;
  /** Date.now() when the connection last came back. */
  backAt: number | null;
  /** Something here hasn't reached the server. */
  unsent: boolean;
  /** Ticks, adds and removes: on screen now, saved as soon as they can be. */
  change: (changes: ShoppingChange[]) => void;
  /** For what is saved another way (staples, aisles): what the server has just agreed to. */
  patch: (update: (data: ShoppingListData) => ShoppingListData) => void;
}

/**
 * One shopping list, kept up to date while it is on screen: everyone's ticks
 * appear within a few seconds, and it goes on working with no signal.
 *
 * It asks every few seconds rather than being told. A held-open connection
 * would be a little quicker, but home servers sit behind every kind of
 * reverse proxy, several of which buffer or cut one; and a phone going
 * through a shop loses it without either end noticing, where a question that
 * gets no answer says so at once. An unchanged list costs an empty reply, and
 * a page that isn't being looked at asks nothing.
 */
export function useShoppingList({
  owner: { scope, userId },
  range: { from, to },
  picked,
  units,
  initial,
  savedCopy,
}: {
  owner: ListOwner;
  range: DateRange;
  /** Whether those are dates someone chose, rather than a week. */
  picked: boolean;
  /** Kept with the copy for when there is no server to say. */
  units: UnitSystem;
  initial: ShoppingListData;
  /** Set when `initial` is this device's copy rather than the server's page. */
  savedCopy?: { range: DateRange; asOf: number };
}): ShoppingListState {
  const listKey = `${from}|${to}|${scope}|${userId}`;
  const [copy, setCopy] = useState<Copy>(() => ({
    data: initial,
    range: savedCopy?.range ?? { from, to },
    asOf: savedCopy?.asOf ?? null,
    version: null,
    covers: -1,
    epoch: 0,
  }));

  // Take the server's list whenever it hands over a new one: a different plan
  // or week, or a plan write (shaking the jar, editing a slot), which ends in
  // a router.refresh() that builds this from the same data as the grid above.
  // `initial.days` is a prop reference, so this happens only when the server
  // has rendered again. Adjusted during render, so the old list never paints
  // after the new one has arrived.
  const [synced, setSynced] = useState<{ days: ShoppingListDayData[]; listKey: string }>({
    days: initial.days,
    listKey,
  });
  if (synced.days !== initial.days || synced.listKey !== listKey) {
    setSynced({ days: initial.days, listKey });
    setCopy((prev) => ({
      // What was added by hand belongs to one week of one plan, so another
      // list starts with its own. Staples and aisles are the whole household's.
      data: {
        ...prev.data,
        days: initial.days,
        extras: synced.listKey === listKey ? prev.data.extras : initial.extras,
      },
      range: { from, to },
      asOf: null,
      version: null,
      covers: -1,
      epoch: prev.epoch + 1,
    }));
  }

  const outbox = useSyncExternalStore(subscribeOutbox, outboxState, serverOutboxState);
  const { changes, link, backAt, stale } = outbox;
  const data = useMemo(
    () => applyChanges(copy.data, changesSince(changes, { scope, userId }, copy.covers)),
    [copy.data, copy.covers, changes, scope, userId]
  );

  const latest = useRef(copy);
  const activeAt = useRef(0);
  const askNow = useRef<() => void>(() => {});
  useEffect(() => {
    latest.current = copy;
  }, [copy]);
  useEffect(() => {
    activeAt.current = Date.now();
  }, [changes]);

  useEffect(() => {
    const owner: ListOwner = { scope, userId };
    const range: DateRange = { from, to };
    let stopped = false;
    let asking = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Date.now() at the last answer, and at the last time it was saved with the copy. */
    let heard = 0;
    let savedAt = 0;

    const params = new URLSearchParams({ from, to, scope });
    if (userId) params.set("userId", userId);

    function keep({ data, covers, asOf }: Pick<Copy, "data" | "covers" | "asOf">) {
      const { account, changes } = outboxState();
      if (!account || asOf === null) return;
      savedAt = Date.now();
      // Only what the server has said yes to: the rest is kept in the queue.
      const saved = changesSince(changes.filter((c) => c.savedAt !== undefined), owner, covers);
      saveList(account, { owner, range, picked, units, asOf, data: applyChanges(data, saved) });
    }

    function later(ms: number) {
      clearTimeout(timer);
      if (!stopped && document.visibilityState === "visible") timer = setTimeout(ask, ms);
    }

    async function ask() {
      if (asking || stopped) return;
      clearTimeout(timer);
      asking = true;
      const wait = await askOnce();
      asking = false;
      if (wait !== null) later(wait);
    }

    /** Asks, and answers how long to wait before asking again; null for never. */
    async function askOnce(): Promise<number | null> {
      const { version, epoch } = latest.current;
      const { account, link: before } = outboxState();
      if (before === "signed-out") return null;
      if (account) params.set("account", account);
      if (version) params.set("have", version);
      else params.delete("have");
      const asked = performance.now();
      const res = await apiFetch(`/api/shopping-list?${params}`, { cache: "no-store", timeoutMs: PATIENCE_MS });
      if (stopped) return null;

      if (res.status === 401) {
        noteSignedOut();
        return null;
      }
      const unchanged = res.status === 204;
      const list = res.ok && !unchanged ? await readList(res) : null;
      if (stopped) return null;
      if (noAnswer(res) || (res.ok && !unchanged && !list)) {
        noteNoAnswer();
        if (heard) setCopy((c) => (c.version && c.asOf !== heard ? { ...c, asOf: heard } : c));
        return RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!;
      }
      failures = 0;
      noteAnswer();
      if (!res.ok) {
        // This list isn't theirs to see any more, here or offline.
        if (account && (res.status === 403 || res.status === 404)) forgetListsOf(account, owner);
        return null;
      }
      // The page has had a newer list from elsewhere since asking.
      if (latest.current.epoch !== epoch) return 0;

      heard = Date.now();
      if (list) {
        activeAt.current = heard;
        const next = { data: list.data, range, asOf: heard, version: list.version, covers: asked, epoch };
        setCopy((c) => (c.epoch === epoch ? next : c));
        keep(next);
      } else {
        const { covers } = latest.current;
        if (outboxState().changes.some((c) => c.savedAt !== undefined && c.savedAt > covers && c.savedAt < asked)) {
          setCopy((c) => (c.epoch === epoch ? { ...c, covers: asked } : c));
        }
        if (heard - savedAt > RESAVE_MS) keep({ ...latest.current, asOf: heard });
      }
      return heard - activeAt.current > IDLE_AFTER_MS ? ASK_IDLE_MS : ASK_MS;
    }

    // Back in the hand, or back in signal: what happened meanwhile, now.
    const look = () => {
      if (document.visibilityState !== "visible") {
        clearTimeout(timer);
        if (heard && latest.current.version) keep({ ...latest.current, asOf: heard });
        return;
      }
      activeAt.current = Date.now();
      void ask();
    };
    askNow.current = () => later(0);
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    window.addEventListener("pageshow", look);
    return () => {
      stopped = true;
      clearTimeout(timer);
      askNow.current = () => {};
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
      window.removeEventListener("pageshow", look);
    };
  }, [from, to, picked, units, scope, userId]);

  useEffect(() => {
    if (stale > 0) askNow.current();
  }, [stale]);

  const change = useCallback((made: ShoppingChange[]) => makeChanges({ scope, userId }, made), [scope, userId]);
  const patch = useCallback(
    (fn: (data: ShoppingListData) => ShoppingListData) =>
      setCopy((c) => ({ ...c, data: fn(c.data), version: null, epoch: c.epoch + 1 })),
    []
  );
  const unsent = changes.some((c) => c.savedAt === undefined);

  return { data, range: copy.range, asOf: copy.asOf, link, backAt, unsent, change, patch };
}

/** The answer, if it is one: a captive portal's page is a 200 as well. */
async function readList(res: Response): Promise<{ data: ShoppingListData; version: string } | null> {
  const body = (await res.json().catch(() => null)) as (ShoppingListData & { version?: string }) | null;
  if (!body?.version || !Array.isArray(body.days) || !Array.isArray(body.extras)) return null;
  const { days, extras, staples, aisleCorrections, version } = body;
  return { data: { days, extras, staples, aisleCorrections }, version };
}
