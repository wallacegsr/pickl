"use client";

import type { ReactNode } from "react";
import { Dropdown } from "react-bootstrap";
import { MoreHorizontal } from "lucide-react";

/**
 * "⋯": where a screen's secondary actions live, so its one main action stands
 * alone. Items are ordinary `<Dropdown.Item>`s (re-exported below as
 * `OverflowMenu.Item`); put a destructive one last, after a divider, with
 * `className="text-danger"`.
 *
 * react-bootstrap's Dropdown supplies the keyboard behaviour and the aria
 * wiring. Its menu is not portalled, so it is positioned with
 * floatingPopperConfig() to escape the scrolling widget bodies and cards it
 * often sits in.
 */
export default function OverflowMenu({
  label,
  text,
  icon,
  align = "end",
  drop,
  className,
  size = 18,
  children,
}: {
  /** The accessible name, e.g. "More actions for Fish Pie". */
  label: string;
  /** A visible label beside the dots ("This week"). Omit for dots alone. */
  text?: ReactNode;
  /** Replaces the dots. */
  icon?: ReactNode;
  align?: "start" | "end";
  drop?: "up" | "down" | "start" | "end";
  className?: string;
  size?: number;
  children: ReactNode;
}) {
  return (
    <Dropdown
      align={align}
      drop={drop}
      className={className ? `pickl-overflow ${className}` : "pickl-overflow"}
      // Inside a clickable card or a draggable widget header, using the menu
      // must not also open the card or start a drag. On the wrapper, not the
      // toggle: an onClick on the toggle replaces the one that opens it.
      onClick={(e: React.MouseEvent) => e.stopPropagation()}
      onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
      onTouchStart={(e: React.TouchEvent) => e.stopPropagation()}
    >
      <Dropdown.Toggle
        // A plain <button>: the default is a Bootstrap Button, whose
        // btn btn-primary classes leak primary-button styles into this one.
        as="button"
        type="button"
        bsPrefix={`pickl-overflow-toggle${text ? " has-label" : ""}`}
        aria-label={label}
        title={text ? undefined : label}
      >
        {text}
        {icon ?? <MoreHorizontal size={size} aria-hidden="true" />}
      </Dropdown.Toggle>
      <Dropdown.Menu className="pickl-overflow-menu" popperConfig={floatingPopperConfig()}>
        {children}
      </Dropdown.Menu>
    </Dropdown>
  );
}

/**
 * Popper options for a menu that has to escape its surroundings: fixed, so an
 * `overflow` ancestor can't clip it, and kept on screen against the page
 * rather than against those ancestors. Popper's default boundary is the
 * element's "clipping parents"; inside a short scrolling widget body that box
 * is too small to hold the menu, and keeping it in there flung the menu to
 * the top of the window.
 */
export function floatingPopperConfig() {
  const boundary = typeof document === "undefined" ? undefined : document.body;
  return {
    strategy: "fixed" as const,
    modifiers: boundary
      ? [
          { name: "preventOverflow", options: { boundary, padding: 8 } },
          { name: "flip", options: { boundary, padding: 8 } },
        ]
      : [],
  };
}

OverflowMenu.Item = Dropdown.Item;
OverflowMenu.Divider = Dropdown.Divider;
OverflowMenu.Header = Dropdown.Header;
