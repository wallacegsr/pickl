"use client";

import { useSyncExternalStore } from "react";
import { SHOPPING_DAYS, type ShoppingDays } from "@/lib/shoppingDates";
import type { ShoppingListView } from "@/lib/shoppingListExport";

/**
 * The shopping list's two switches — which days, and By meal | Combined —
 * remembered per device.
 *
 * localStorage rather than the database, like the plan's column widths: the
 * list you want at a desk (by meal, planning) and in a shop (combined, by
 * aisle) are different, so a phone and a laptop may sensibly disagree.
 * Each defaults to what the list showed before there was a choice, so nobody's
 * changes until they make one.
 *
 * useSyncExternalStore with the default as the server snapshot, so the server
 * render and hydration agree and a saved choice swaps in straight after. The
 * panel on /plan and the one on /shopping read the same keys, and another
 * tab's change arrives through the storage event.
 */
function rememberedChoice<T extends string>(storageKey: string, choices: readonly T[], initial: T) {
  /** Same-tab notification: the storage event only fires in other tabs. */
  const changeEvent = `${storageKey}-change`;
  /** Where the choice lives when storage refuses it (private browsing), for this page's life. */
  let fallback = initial;

  function read(): T {
    try {
      const stored = window.localStorage.getItem(storageKey) as T | null;
      if (stored !== null && choices.includes(stored)) return stored;
    } catch {
      // Storage blocked: fall through to the in-memory choice.
    }
    return fallback;
  }

  function subscribe(onChange: () => void) {
    window.addEventListener("storage", onChange);
    window.addEventListener(changeEvent, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(changeEvent, onChange);
    };
  }

  function choose(next: T) {
    fallback = next;
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Remembered in memory only; see `fallback`.
    }
    window.dispatchEvent(new Event(changeEvent));
  }

  const serverSnapshot = () => initial;
  return { subscribe, read, serverSnapshot, choose };
}

const view = rememberedChoice<ShoppingListView>("pickl-shopping-view-v1", ["meal", "combined"], "meal");
const days = rememberedChoice<ShoppingDays>("pickl-shopping-days-v1", SHOPPING_DAYS, "today");

export function useShoppingView(): [ShoppingListView, (view: ShoppingListView) => void] {
  return [useSyncExternalStore(view.subscribe, view.read, view.serverSnapshot), view.choose];
}

/** Which days of the current week's list to show; other weeks are shown whole. */
export function useShoppingDays(): [ShoppingDays, (days: ShoppingDays) => void] {
  return [useSyncExternalStore(days.subscribe, days.read, days.serverSnapshot), days.choose];
}
