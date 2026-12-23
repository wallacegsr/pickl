"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import NavPending from "./NavPending";
import { isItemActive, itemHref, itemsFor } from "./navItems";

/**
 * Phone navigation: the primary destinations as a fixed bar along the bottom.
 *
 * Replaces the off-canvas drawer below 768px. The drawer cost two taps to
 * reach anywhere (open, then choose) and hid where you currently were; a
 * bottom bar shows all four destinations and the active one at all times, and
 * sits within thumb reach rather than at the top corner of the screen.
 *
 * Renders from SIDEBAR_ITEMS, the same array the desktop sidebar uses, so the
 * two can only differ where an item says so (`only`): the bar trades Tags for
 * Cook, which on a phone in a kitchen is the more useful thumb-reach button.
 */
export default function BottomNav() {
  const pathname = usePathname();
  const search = useSearchParams();

  return (
    <nav className="pickl-bottomnav" aria-label="Primary">
      {itemsFor("bottom").map((item) => {
        const active = isItemActive(item, pathname);
        const { Icon } = item;
        return (
          <Link
            key={item.href}
            href={itemHref(item, pathname, search)}
            prefetch={item.noPrefetch ? false : undefined}
            className={`pickl-bottomnav-item${active ? " active" : ""}`}
            // The bar is the only nav on a phone, so the current page needs to
            // be announced, not just coloured.
            aria-current={active ? "page" : undefined}
          >
            <Icon size={22} />
            <span className="pickl-bottomnav-label">
              {item.shortLabel ?? item.label}
            </span>
            <NavPending />
          </Link>
        );
      })}
    </nav>
  );
}
