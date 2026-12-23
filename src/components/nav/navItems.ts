import type React from "react";
import {
  BasketIcon,
  BookIcon,
  CalendarIcon,
  CookIcon,
  JarIcon,
  TagIcon,
  type IconProps,
} from "./icons";

/**
 * The primary destinations in the left sidebar.
 *
 * This array is the ONLY place a sidebar destination is declared — the rail,
 * the expanded sidebar and the mobile drawer all render from it, so adding a
 * new one (Tags, say) is a single entry here and nothing else.
 *
 * `matchPrefix` drives active highlighting: /plan is an exact match because it
 * has no children, while /recipes and /reports own their subtrees (e.g.
 * /recipes/new must still light up "Recipes").
 */
export interface SidebarItem {
  href: string;
  label: string;
  /**
   * Used by the phone bottom bar, where each item gets a quarter of the
   * screen. Only set it where `label` would not survive that — the bar falls
   * back to `label`, so most items need nothing here.
   */
  shortLabel?: string;
  Icon: (props: IconProps) => React.ReactElement;
  /** Extra context, shown as the tooltip — the only label when collapsed. */
  description?: string;
  /** Highlight on any descendant route, not just an exact URL match. */
  matchPrefix?: boolean;
  /**
   * Where the item appears, when not everywhere. A phone bar has room for
   * five; the desktop sidebar has room for everything. Unset means both.
   */
  only?: "sidebar" | "bottom";
  /**
   * Skip Next's link prefetch. For a destination that only computes a
   * redirect from the clock, where prefetching would run that work on every
   * page view for a tap that may never come.
   */
  noPrefetch?: boolean;
}

export const SIDEBAR_ITEMS: SidebarItem[] = [
  {
    href: "/plan",
    label: "Plan",
    Icon: CalendarIcon,
    description: "This week's meals and your dashboard widgets.",
  },
  {
    href: "/shopping",
    label: "Shopping List",
    // Five items share a phone's width, so this one needs the short form.
    shortLabel: "Shopping",
    Icon: BasketIcon,
    description: "What your planned meals need, with what you already have ticked off.",
  },
  {
    href: "/recipes",
    label: "Recipes",
    Icon: BookIcon,
    description: "Everything in the jar — shared and private recipes.",
    matchPrefix: true,
  },
  {
    href: "/tags",
    label: "Tags",
    Icon: TagIcon,
    description:
      "Rename, merge, delete or add the words you file recipes under.",
    matchPrefix: true,
    // Tag housekeeping is a desk job. On a phone its slot goes to Cook, and
    // Tags is a button in the Recipes page header instead.
    only: "sidebar",
  },
  {
    // Not a page of its own: /cook finds the next planned meal and opens that
    // recipe in cook mode, or says there is nothing planned.
    href: "/cook",
    label: "Cook",
    Icon: CookIcon,
    description: "Open the next planned meal, ready to cook.",
    only: "bottom",
    noPrefetch: true,
  },
  {
    href: "/reports",
    label: "Past Preserves",
    // Two words do not fit a quarter of a phone screen; this keeps the
    // preserves joke rather than falling back to "Reports".
    shortLabel: "Preserves",
    Icon: JarIcon,
    description:
      "Meal history, how often each recipe gets planned, what you rated, and the full change log.",
    matchPrefix: true,
  },
];

/**
 * Pages that show one plan — which week, household or private, whose. Moving
 * between them keeps that choice, so the shopping list you open from your
 * private plan is your private plan's list, not the household's.
 */
const PLAN_CONTEXT_PATHS = ["/plan", "/shopping"];
/**
 * Destinations that take the plan context but do not give it: Cook from your
 * private plan should cook from your private plan. /cook only ever
 * redirects, so it has no context of its own to pass on.
 */
const PLAN_CONTEXT_TARGETS = [...PLAN_CONTEXT_PATHS, "/cook"];
const PLAN_CONTEXT_PARAMS = ["week", "scope", "userId"];

/**
 * An item's link, carrying the plan context across when both ends have one.
 * The page you're already on leaves the week out, so tapping Plan while
 * looking at another week comes back to this one.
 */
export function itemHref(
  item: SidebarItem,
  pathname: string | null,
  search: URLSearchParams | null
): string {
  if (!pathname || !search) return item.href;
  if (!PLAN_CONTEXT_TARGETS.includes(item.href) || !PLAN_CONTEXT_PATHS.includes(pathname)) {
    return item.href;
  }
  const carried = new URLSearchParams();
  for (const key of PLAN_CONTEXT_PARAMS) {
    if (key === "week" && item.href === pathname) continue;
    const value = search.get(key);
    if (value) carried.set(key, value);
  }
  const qs = carried.toString();
  return qs ? `${item.href}?${qs}` : item.href;
}

/** The items for one of the two navs, in order. */
export function itemsFor(nav: "sidebar" | "bottom"): SidebarItem[] {
  return SIDEBAR_ITEMS.filter((item) => !item.only || item.only === nav);
}

/** Whether `pathname` should highlight `item`. */
export function isItemActive(item: SidebarItem, pathname: string | null) {
  if (!pathname) return false;
  return item.matchPrefix ? pathname.startsWith(item.href) : pathname === item.href;
}
