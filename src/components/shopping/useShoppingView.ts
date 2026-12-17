"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { ShoppingListView } from "@/lib/shoppingListExport";

/**
 * The shopping list's By meal | Combined choice, remembered per device.
 *
 * localStorage rather than the database, like the plan's column widths: the
 * list you want at a desk (by meal, planning) and in a shop (combined, by
 * aisle) are different, so a phone and a laptop may sensibly disagree.
 * Defaults to By meal, so nobody's list changes until they choose.
 *
 * useSyncExternalStore with "meal" as the server snapshot, so the server
 * render and hydration agree and a saved "combined" swaps in straight after.
 * The panel on /plan and the one on /shopping read the same key, and another
 * tab's change arrives through the storage event.
 */

const STORAGE_KEY = "pickl-shopping-view-v1";
/** Same-tab notification: the storage event only fires in other tabs. */
const CHANGE_EVENT = "pickl-shopping-view-change";

/** Where the choice lives when storage refuses it (private browsing), for this page's life. */
let fallback: ShoppingListView | null = null;

function read(): ShoppingListView {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "combined" || stored === "meal") return stored;
  } catch {
    // Storage blocked: fall through to the in-memory choice.
  }
  return fallback ?? "meal";
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const serverSnapshot = (): ShoppingListView => "meal";

export function useShoppingView(): [ShoppingListView, (view: ShoppingListView) => void] {
  const view = useSyncExternalStore(subscribe, read, serverSnapshot);
  const setView = useCallback((next: ShoppingListView) => {
    fallback = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Remembered in memory only; see `fallback`.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [view, setView];
}
