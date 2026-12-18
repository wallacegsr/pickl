"use client";

import { useId, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import type { MealType } from "@/db/schema";
import {
  sourcesSummary,
  type CombinedShoppingItem,
  type CombinedShoppingList,
  type ShoppingSource,
} from "@/lib/shoppingCombine";
import CrossedOffGroup from "./CrossedOffGroup";
import ShoppingItemMenu, { type ShoppingItemAction } from "./ShoppingItemMenu";
import ShoppingRow from "./ShoppingRow";
import { useCrossOff } from "./useCrossOff";

const MEAL_LABELS: Record<MealType, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };

/**
 * The line under a row: "Shakshuka · Thu" when one meal needs it, "For 3
 * meals" when several do. The whole story ("Bolognese · Mon, Curry · Thu")
 * is one tap away under the chevron, and at a glance in a shop the count is
 * what matters.
 */
function shortSummary(sources: readonly ShoppingSource[]): string {
  const meals = new Set<string>();
  let byHand = false;
  for (const s of sources) {
    if (s.kind === "extra") byHand = true;
    else meals.add(`${s.recipeName} · ${s.dayOfWeek.slice(0, 3)}`);
  }
  if (meals.size === 0) return "Added by hand";
  if (meals.size === 1 && !byHand) return [...meals][0];
  const forMeals = meals.size === 1 ? [...meals][0] : `For ${meals.size} meals`;
  return byHand ? `${forMeals} · added by hand` : forMeals;
}

/**
 * The Combined shopping list: one row per food, added up across the days in
 * view and the week's extras, grouped by aisle in the order a shop is walked.
 * Ticked rows leave their aisle for "Crossed off" below every aisle, and go
 * back to it when unticked.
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
  const cross = useCrossOff();

  function toggleOpen(key: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Ids by position in the whole list, which ticking doesn't change, so a row
  // keeps its id (and its label its box) as it moves between sections.
  const all = list.groups.flatMap((group) => group.items);
  const idOf = new Map(all.map((item, n) => [item.key, `${baseId}-${n}`]));
  const showsOpen = (item: CombinedShoppingItem) => !item.onHand || cross.isLingering(item.key);
  const crossedOff = all.filter((item) => !showsOpen(item));
  const tickedCount = all.filter((item) => item.onHand).length;
  const openGroups = list.groups
    .map((group) => ({ ...group, items: group.items.filter(showsOpen) }))
    .filter((group) => group.items.length > 0);

  function row(item: CombinedShoppingItem) {
    const id = idOf.get(item.key)!;
    const expanded = open.has(item.key);
    const summary = shortSummary(item.sources);
    const fullSummary = sourcesSummary(item.sources);
    const actions: ShoppingItemAction[] = [{ label: "Move to aisle…", onSelect: () => onMoveAisle(item) }];
    // A staple only ever covers recipes' lines (extras are always to
    // buy), so an item made only of extras has nothing it could hide.
    if (onAlwaysHave && item.sources.some((s) => s.kind === "line")) {
      actions.push({ label: "Always have this", onSelect: () => onAlwaysHave(item) });
    }
    return (
      <ShoppingRow
        key={item.key}
        id={id}
        checked={item.onHand}
        onChange={(checked, input) => {
          if (checked) cross.tick(item.key, input);
          else cross.untick(item.key, input);
          onToggle(item, checked);
        }}
        label={item.label}
        sub={summary}
        lingering={cross.isLingering(item.key)}
        arriving={cross.isArriving(item.key)}
        actions={
          <>
            <button
              type="button"
              className={`pickl-shop-iconbtn pickl-shop-chevron${expanded ? " is-open" : ""}`}
              aria-expanded={expanded}
              aria-controls={expanded ? `${id}-detail` : undefined}
              aria-label={`${expanded ? "Hide" : "Show"} what ${item.label} is for`}
              title={expanded ? "Hide details" : "What it's for"}
              onClick={() => toggleOpen(item.key)}
            >
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            <ShoppingItemMenu itemLabel={item.label} actions={actions} />
          </>
        }
        detail={
          expanded && (
            <div id={`${id}-detail`} className="pickl-shop-detail">
              {/* Only when the line under the row was a count ("For 3 meals"). */}
              {summary.toLowerCase() !== fullSummary.toLowerCase() && (
                <div className="pickl-shop-sub">For {fullSummary}</div>
              )}
              <ul className="pickl-shop-sources">
                {item.sources.map((s, n) =>
                  s.kind === "extra" ? (
                    <li key={`x-${s.id}`}>
                      <span>Added by hand: {s.text}</span>
                      <button
                        type="button"
                        className="pickl-shop-iconbtn pickl-shop-iconbtn-sm"
                        onClick={() => onRemoveExtra(s.id, s.text)}
                        aria-label={`Remove ${s.text}`}
                        title="Remove"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ) : (
                    <li key={`l-${n}`}>
                      {s.recipeName} · {s.dayOfWeek.slice(0, 3)} {MEAL_LABELS[s.mealType].toLowerCase()}: {s.text}
                    </li>
                  )
                )}
              </ul>
            </div>
          )
        }
      />
    );
  }

  return (
    <>
      <div className="pickl-shop-open">
        {openGroups.map((group) => {
          const g = list.groups.findIndex((x) => x.aisle === group.aisle);
          return (
            <section key={group.aisle} className="pickl-shop-group" aria-labelledby={`${baseId}-aisle-${g}`}>
              <h6 id={`${baseId}-aisle-${g}`} className="pickl-shop-aisle">
                {group.label}
              </h6>
              <ul className="pickl-shop-list">{group.items.map(row)}</ul>
            </section>
          );
        })}
        {openGroups.length === 0 && crossedOff.length > 0 && (
          <p className="pickl-shop-empty">Everything&rsquo;s crossed off.</p>
        )}
      </div>
      <CrossedOffGroup count={tickedCount}>{crossedOff.map(row)}</CrossedOffGroup>
    </>
  );
}
