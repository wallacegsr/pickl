"use client";

import { Dropdown } from "react-bootstrap";
import { MoreHorizontal } from "lucide-react";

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
 * Bootstrap's dropdown is keyboard operable (Enter/Space to open, arrows to
 * move) and only mounts its menu when opened, so a long list stays light.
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
    <Dropdown align="end" className="pickl-shop-menu">
      <Dropdown.Toggle
        variant="link"
        size="sm"
        className="pickl-shop-iconbtn text-body-secondary"
        aria-label={`More for ${itemLabel}`}
        title="More"
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </Dropdown.Toggle>
      {/* Fixed positioning: rows sit inside .table-responsive and a scrolling
          dashboard widget, either of which would clip an absolute menu. */}
      <Dropdown.Menu popperConfig={{ strategy: "fixed" }}>
        {actions.map((action) => (
          <Dropdown.Item key={action.label} as="button" type="button" onClick={action.onSelect}>
            {action.label}
          </Dropdown.Item>
        ))}
      </Dropdown.Menu>
    </Dropdown>
  );
}
