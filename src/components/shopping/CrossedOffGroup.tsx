"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

/**
 * "Crossed off (n)": what has been ticked, at the bottom of the list so what
 * is left to find stays at the top. Open to begin with — a ticked row has to
 * land somewhere visible, or ticking reads as deleting — and closable once
 * it is only clutter.
 *
 * `count` includes rows still lingering in place, so the number moves the
 * moment a box is ticked.
 */
export default function CrossedOffGroup({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const listId = useId();
  if (count === 0) return null;

  return (
    <section className="pickl-shop-done">
      <button
        type="button"
        className="pickl-shop-disclosure pickl-shop-done-toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        <span>Crossed off ({count})</span>
      </button>
      {open && (
        <ul id={listId} className="pickl-shop-list">
          {children}
        </ul>
      )}
    </section>
  );
}
