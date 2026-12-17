"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import type { MealType } from "@/db/schema";
import { sourcesSummary, type CombinedShoppingItem, type CombinedShoppingList } from "@/lib/shoppingCombine";
import ShoppingItemMenu, { type ShoppingItemAction } from "./ShoppingItemMenu";

const MEAL_LABELS: Record<MealType, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };

/**
 * The Combined shopping list: one row per food, added up across the days in
 * view and the week's extras, grouped by aisle in the order a shop is walked.
 *
 * A row's tick is every line under it: it shows ticked only when all of them
 * are, and ticking it ticks them all (src/app/api/shopping-list/bulk). The
 * chevron opens what it is for and the lines as the recipes wrote them, which
 * is also where an extra added by hand can be removed.
 */
export default function CombinedView({
  list,
  onToggle,
  onMoveAisle,
  onAlwaysHave,
  onRemoveExtra,
}: {
  list: CombinedShoppingList;
  onToggle: (item: CombinedShoppingItem, onHand: boolean) => void;
  onMoveAisle: (item: CombinedShoppingItem) => void;
  /** Absent when staples can't be added from here. */
  onAlwaysHave?: (item: CombinedShoppingItem) => void;
  onRemoveExtra: (id: string, text: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const baseId = useId();

  function toggleOpen(key: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <>
      {list.groups.map((group, g) => (
        <section key={group.aisle} className="mb-3" aria-labelledby={`${baseId}-aisle-${g}`}>
          <h6 id={`${baseId}-aisle-${g}`} className="pickl-shop-aisle">
            {group.label}
          </h6>
          <ul className="pickl-shop-list">
            {group.items.map((item, i) => {
              const id = `${baseId}-${g}-${i}`;
              const expanded = open.has(item.key);
              const actions: ShoppingItemAction[] = [
                { label: "Move to aisle…", onSelect: () => onMoveAisle(item) },
              ];
              // A staple only ever covers recipes' lines (extras are always to
              // buy), so an item made only of extras has nothing it could hide.
              if (onAlwaysHave && item.sources.some((s) => s.kind === "line")) {
                actions.push({ label: "Always have this", onSelect: () => onAlwaysHave(item) });
              }
              return (
                <li key={item.key} className={`pickl-shop-item${item.onHand ? " is-on" : ""}`}>
                  <input
                    type="checkbox"
                    id={id}
                    className="form-check-input pickl-shop-check"
                    checked={item.onHand}
                    onChange={(e) => onToggle(item, e.target.checked)}
                  />
                  <div className="pickl-shop-text">
                    <label htmlFor={id} className="pickl-shop-label">
                      {item.label}
                    </label>
                    {expanded && (
                      <div id={`${id}-detail`} className="pickl-shop-detail">
                        <div className="pickl-shop-sub">For {sourcesSummary(item.sources)}</div>
                        <ul className="pickl-shop-sources">
                          {item.sources.map((s, n) =>
                            s.kind === "extra" ? (
                              <li key={`x-${s.id}`}>
                                <span>Added by hand: {s.text}</span>
                                <button
                                  type="button"
                                  className="pickl-shop-iconbtn text-body-secondary"
                                  onClick={() => onRemoveExtra(s.id, s.text)}
                                  aria-label={`Remove ${s.text}`}
                                  title="Remove"
                                >
                                  <X size={14} aria-hidden="true" />
                                </button>
                              </li>
                            ) : (
                              <li key={`l-${n}`}>
                                {s.recipeName} · {s.dayOfWeek.slice(0, 3)} {MEAL_LABELS[s.mealType].toLowerCase()}:{" "}
                                {s.text}
                              </li>
                            )
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="pickl-shop-iconbtn text-body-secondary"
                    aria-expanded={expanded}
                    aria-controls={expanded ? `${id}-detail` : undefined}
                    aria-label={`${expanded ? "Hide" : "Show"} what ${item.label} is for`}
                    title={expanded ? "Hide details" : "What it's for"}
                    onClick={() => toggleOpen(item.key)}
                  >
                    {expanded ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
                  </button>
                  <ShoppingItemMenu itemLabel={item.label} actions={actions} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
