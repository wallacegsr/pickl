"use client";

import OverflowMenu from "@/components/ui/OverflowMenu";

export interface ShoppingItemAction {
  label: string;
  onSelect: () => void;
}

/**
 * The "⋯" on a shopping-list row: Move to aisle…, Always have this.
 *
 * Behind a menu rather than as buttons on the row because both change things
 * for the whole household, and a row is mostly a big tick target in a shop —
 * a stray thumb should tick, not decide the household always has eggs.
 * The app's shared "⋯" (a Bootstrap dropdown underneath) is keyboard operable
 * (Enter/Space to open, arrows to move), only mounts its menu when opened, so
 * a long list stays light, and floats it free of the scrolling dashboard
 * widget, which would otherwise clip it.
 */
export default function ShoppingItemMenu({
  itemLabel,
  actions,
}: {
  /** What the row is, for the button's accessible name. */
  itemLabel: string;
  actions: ShoppingItemAction[];
}) {
  if (actions.length === 0) return null;
  return (
    <OverflowMenu label={`More for ${itemLabel}`} className="pickl-shop-menu">
      {actions.map((action) => (
        <OverflowMenu.Item key={action.label} as="button" type="button" onClick={action.onSelect}>
          {action.label}
        </OverflowMenu.Item>
      ))}
    </OverflowMenu>
  );
}
