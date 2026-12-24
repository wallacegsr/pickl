"use client";

import type { ReactNode } from "react";

/**
 * One line of the shopping list, in every view: a round tick, the item, an
 * optional quiet line under it, and its buttons at the end.
 *
 * The label is stretched over the row's text area (see .pickl-shop-label in
 * ui-shopping.css), so a thumb anywhere on it ticks — a row is mostly a tick
 * target in a shop. The buttons and the `detail` below sit outside it, so
 * pressing them never ticks by accident.
 */
export default function ShoppingRow({
  id,
  rowKey,
  checked,
  onChange,
  disabled,
  label,
  ariaLabel,
  sub,
  lingering,
  arriving,
  actions,
  detail,
}: {
  id: string;
  /** The row's key in useCrossOff, which finds a focused row by it. */
  rowKey?: string;
  checked: boolean;
  onChange?: (checked: boolean, input: HTMLInputElement) => void;
  disabled?: boolean;
  label: ReactNode;
  /** Overrides the label as the box's accessible name, where the caller has always named it so. */
  ariaLabel?: string;
  sub?: ReactNode;
  /** Ticked a moment ago and about to move to Crossed off. */
  lingering?: boolean;
  /** Has just moved here; fades in. */
  arriving?: boolean;
  actions?: ReactNode;
  detail?: ReactNode;
}) {
  const subId = sub ? `${id}-sub` : undefined;
  const classes = ["pickl-shop-item"];
  if (checked) classes.push("is-on");
  if (lingering) classes.push("is-leaving");
  if (arriving) classes.push("is-arriving");
  return (
    <li className={classes.join(" ")}>
      <div className="pickl-shop-main">
        <input
          type="checkbox"
          id={id}
          data-row={rowKey}
          className="form-check-input pickl-shop-check"
          checked={checked}
          disabled={disabled}
          readOnly={!onChange}
          onChange={onChange ? (e) => onChange(e.target.checked, e.target) : undefined}
          aria-label={ariaLabel}
          aria-describedby={subId}
        />
        <div className="pickl-shop-text">
          {disabled ? (
            <span className="pickl-shop-label">{label}</span>
          ) : (
            <label htmlFor={id} className="pickl-shop-label">
              {label}
            </label>
          )}
          {sub && (
            <span id={subId} className="pickl-shop-sub">
              {sub}
            </span>
          )}
        </div>
      </div>
      {actions}
      {detail}
    </li>
  );
}
