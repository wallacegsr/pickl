"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { sourcesSummary, type CombinedShoppingItem } from "@/lib/shoppingCombine";

/**
 * "Already in the cupboard (n)": the lines a pantry staple covers, at the
 * bottom of either view and closed until asked for.
 *
 * Shown ticked, with a tick that cannot be changed here — and never written
 * to the database, so taking "salt" off the staples puts every salt line
 * back exactly as it was. To buy one anyway this week, add it as an extra.
 */
export default function CupboardGroup({
  items,
  footer,
}: {
  items: CombinedShoppingItem[];
  /** Where staples are managed, or the manager itself. */
  footer?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (items.length === 0) return null;

  return (
    <section className="pickl-shop-cupboard mt-3">
      <button
        type="button"
        className="pickl-shop-disclosure"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        <span>Already in the cupboard ({items.length})</span>
      </button>
      {open && (
        <div id={listId}>
          <ul className="pickl-shop-list">
            {items.map((item) => (
              <li key={item.key} className="pickl-shop-item is-on">
                <input
                  type="checkbox"
                  className="form-check-input pickl-shop-check"
                  checked
                  disabled
                  aria-label={`${item.label}: always in the cupboard`}
                />
                <div className="pickl-shop-text">
                  <span>{item.label}</span>
                  <span className="pickl-shop-sub">
                    {sourcesSummary(item.sources)}
                    {item.staple ? ` · you always have ${item.staple.name.toLowerCase()}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {footer}
        </div>
      )}
    </section>
  );
}
