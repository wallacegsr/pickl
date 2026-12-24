import { sameOwner, type ListOwner, type ShoppingChange, type ShoppingListData } from "@/lib/shoppingChanges";
import { rangeLength, type DateRange } from "@/lib/shoppingDates";
import type { UnitSystem } from "@/lib/unitSystem";

/**
 * What this device keeps of the shopping list: a copy of the last lists
 * looked at, to read in a shop with no signal, and the changes made to them
 * that haven't reached the server yet.
 *
 * It is the only household data Pickl leaves on a device, so whose it is
 * matters more than having it. Both are stored under the account they belong
 * to and read back only for that account; signing out deletes them, and so
 * does someone else signing in. In localStorage rather than the service
 * worker's cache for the same reason: the page that knows who is signed in is
 * the one that keeps and deletes them.
 *
 * Nothing here throws. Storage can be full, or refused (private browsing), and
 * then there is simply no copy.
 */

export const SAVED_LISTS_KEY = "pickl-shopping-lists-v1";
export const QUEUE_KEY = "pickl-shopping-queue-v1";

/** This week's for the household and yourself, and a few others looked at. */
const MAX_SAVED_LISTS = 6;

export interface SavedList {
  owner: ListOwner;
  range: DateRange;
  /** Whether those are dates someone chose, rather than a week. */
  picked: boolean;
  /** What its amounts were shown in. Absent from a copy an older Pickl made. */
  units?: UnitSystem;
  /** Date.now() when the server last said this was the list. */
  asOf: number;
  data: ShoppingListData;
}

/** A change waiting to be sent, or just saved. */
export interface QueuedChange {
  id: string;
  owner: ListOwner;
  /** Date.now() when it was made. */
  at: number;
  change: ShoppingChange;
  /** performance.now() when the server said it had it. Never stored. */
  savedAt?: number;
}

interface Stored<T> {
  account: string;
  items: T[];
}

function read<T>(key: string): Stored<T> | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "null") as Stored<T> | null;
    return stored && typeof stored.account === "string" && Array.isArray(stored.items) ? stored : null;
  } catch {
    return null;
  }
}

function write<T>(key: string, stored: Stored<T>): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

function remove(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage refused, so there was nothing in it.
  }
}

/** The copies on this device and whose they are, for a page with no server to ask. */
export function readSavedLists(): { account: string; lists: SavedList[] } | null {
  const stored = read<SavedList>(SAVED_LISTS_KEY);
  if (!stored) return null;
  const lists = stored.items.filter((l) => l?.owner && l.range && Array.isArray(l.data?.days) && Array.isArray(l.data.extras));
  return lists.length > 0 ? { account: stored.account, lists } : null;
}

function listsOf(account: string): SavedList[] {
  const stored = readSavedLists();
  return stored?.account === account ? stored.lists : [];
}

/** Keeps a copy of a list, in place of any earlier one of the same days. */
export function saveList(account: string, list: SavedList) {
  const others = listsOf(account).filter(
    (l) => !(sameOwner(l.owner, list.owner) && l.range.from === list.range.from && l.range.to === list.range.to)
  );
  let items = [list, ...others].slice(0, MAX_SAVED_LISTS);
  // Full: the one on screen matters most, so the older ones make room.
  while (!write(SAVED_LISTS_KEY, { account, items })) {
    if (items.length <= 1) return remove(SAVED_LISTS_KEY);
    items = items.slice(0, -1);
  }
}

/** Redraws the copies of one person's lists, for changes the server has just accepted. */
export function updateSavedLists(account: string, owner: ListOwner, update: (data: ShoppingListData) => ShoppingListData) {
  const lists = listsOf(account);
  if (!lists.some((l) => sameOwner(l.owner, owner))) return;
  write(SAVED_LISTS_KEY, {
    account,
    items: lists.map((l) => (sameOwner(l.owner, owner) ? { ...l, data: update(l.data) } : l)),
  });
}

/** For a list this account may no longer see. */
export function forgetListsOf(account: string, owner: ListOwner) {
  write(SAVED_LISTS_KEY, { account, items: listsOf(account).filter((l) => !sameOwner(l.owner, owner)) });
}

/** The server says nobody is signed in here, so nothing stays to be read. */
export function forgetSavedLists() {
  remove(SAVED_LISTS_KEY);
}

export function readQueue(account: string): QueuedChange[] {
  const stored = read<QueuedChange>(QUEUE_KEY);
  return stored?.account === account ? stored.items.filter((c) => c?.id && c.owner && c.change) : [];
}

export function writeQueue(account: string, changes: readonly QueuedChange[]) {
  write(QUEUE_KEY, { account, items: [...changes] });
}

/** Deletes everything kept here, for signing out. */
export function forgetShopping() {
  remove(SAVED_LISTS_KEY);
  remove(QUEUE_KEY);
}

/** Deletes whatever another account left here. */
export function claimShopping(account: string) {
  for (const key of [SAVED_LISTS_KEY, QUEUE_KEY]) {
    const stored = read(key);
    if (stored && stored.account !== account) remove(key);
  }
}

/**
 * The copy to show for a list that can't be fetched: whichever has the most of
 * its days, and the newest of those. A copy of "this week and the next seven
 * days" made on Saturday is still most of Sunday's.
 */
export function bestSavedList(lists: readonly SavedList[], owner: ListOwner, wanted: DateRange): SavedList | null {
  let best: { list: SavedList; days: number } | null = null;
  for (const list of lists) {
    if (!sameOwner(list.owner, owner)) continue;
    const from = list.range.from > wanted.from ? list.range.from : wanted.from;
    const to = list.range.to < wanted.to ? list.range.to : wanted.to;
    const days = from <= to ? rangeLength({ from, to }) : 0;
    if (days === 0) continue;
    if (!best || days > best.days || (days === best.days && list.asOf > best.list.asOf)) best = { list, days };
  }
  return best?.list ?? null;
}
