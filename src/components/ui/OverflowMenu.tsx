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
 * wiring. The menu renders in a portal-free popper, so it is clipped by an
 * `overflow: hidden` ancestor; pass `popperConfig={{ strategy: "fixed" }}`
 * (the default here) to escape one.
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
    <Dropdown align={align} drop={drop} className={className}>
      <Dropdown.Toggle
        bsPrefix={`pickl-overflow-toggle${text ? " has-label" : ""}`}
        aria-label={label}
        title={text ? undefined : label}
        // Inside a clickable card or a draggable widget header, opening the
        // menu must not also open the card or start a drag.
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        {text}
        {icon ?? <MoreHorizontal size={size} aria-hidden="true" />}
      </Dropdown.Toggle>
      <Dropdown.Menu className="pickl-overflow-menu" popperConfig={{ strategy: "fixed" }}>
        {children}
      </Dropdown.Menu>
    </Dropdown>
  );
}

OverflowMenu.Item = Dropdown.Item;
OverflowMenu.Divider = Dropdown.Divider;
OverflowMenu.Header = Dropdown.Header;
