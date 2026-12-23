"use client";

import { useSyncExternalStore } from "react";
import WidgetFrame from "./WidgetFrame";
import {
  DASHBOARD_COLS,
  DASHBOARD_MARGIN,
  DASHBOARD_ROW_HEIGHT,
  DASHBOARD_STACK_BREAKPOINT,
  flowColumns,
  phoneReadingOrder,
  visibleWidgetsInReadingOrder,
  type DashboardLayout,
  type DashboardLayoutItem,
} from "@/lib/dashboard/widgets";

const [MARGIN_X, MARGIN_Y] = DASHBOARD_MARGIN;

const NARROW = `(max-width: ${DASHBOARD_STACK_BREAKPOINT - 0.02}px)`;

function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the board is a phone's stacked list. False on the server and while hydrating. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false
  );
}

/**
 * The geometry react-grid-layout uses, expressed in CSS, so opening "Edit
 * layout" on a board someone arranged finds every widget where it already was.
 *
 * The formulas are react-grid-layout's own, transcribed: an item's width is
 * `w * (containerWidth + marginX) / cols - marginX`, and with containerPadding
 * zeroed its left is the same expression over `x`. Writing the horizontal
 * terms as `calc()` over `100%` means the browser solves them without anybody
 * measuring the container.
 */
function placedStyle(item: DashboardLayoutItem): React.CSSProperties {
  return {
    left: `calc((100% + ${MARGIN_X}px) * ${item.x / DASHBOARD_COLS})`,
    width: `calc((100% + ${MARGIN_X}px) * ${item.w / DASHBOARD_COLS} - ${MARGIN_X}px)`,
    top: item.y * (DASHBOARD_ROW_HEIGHT + MARGIN_Y),
    height: item.h * (DASHBOARD_ROW_HEIGHT + MARGIN_Y) - MARGIN_Y,
  };
}

/**
 * The /plan board as it is looked at, which is nearly always: plain HTML and
 * CSS, the same from the server's first paint onwards. Nothing is measured
 * and nothing is swapped in afterwards, so each widget mounts once.
 *
 * Two arrangements:
 *
 *  - Nobody has arranged it: two columns that flow. Each widget is as tall as
 *    what is in it and the page is the only thing that scrolls.
 *  - Someone has: their widgets, at the places and sizes they chose. A size
 *    is a choice too, so one smaller than its content scrolls inside.
 *
 * Below the phone breakpoint both become one stacked list, by media query
 * (.pickl-dashboard-flow and .pickl-dashboard-placed in the stylesheet).
 */
export default function DashboardBoard({ layout }: { layout: DashboardLayout }) {
  const narrow = useNarrow();
  const columns = flowColumns(layout);

  if (!columns) {
    const height = layout.items.reduce(
      (max, item) => Math.max(max, (item.y + item.h) * (DASHBOARD_ROW_HEIGHT + MARGIN_Y) - MARGIN_Y),
      0
    );
    return (
      <div className="pickl-dashboard-placed" style={{ height }}>
        {visibleWidgetsInReadingOrder(layout).map((item) => (
          <div key={item.i} className="pickl-dashboard-placed-item" style={placedStyle(item)}>
            <WidgetFrame id={item.i} />
          </div>
        ))}
      </div>
    );
  }

  // On a phone the week comes before the shake (see phoneReadingOrder). The
  // style sheet does that from the first paint through `order`; once running,
  // the elements themselves are put in that order too, so the keyboard and a
  // screen reader follow what is on screen. Both sit in the same column, so
  // React moves them rather than mounting them again.
  const phone = phoneReadingOrder(layout).map((item) => item.i);
  const rank = (item: DashboardLayoutItem) => phone.indexOf(item.i);
  const column = (items: DashboardLayoutItem[]) =>
    (narrow ? [...items].sort((a, b) => rank(a) - rank(b)) : items).map((item) => (
      <div
        key={item.i}
        className="pickl-dashboard-flow-item"
        style={{ "--pickl-phone-order": rank(item) } as React.CSSProperties}
      >
        <WidgetFrame id={item.i} />
      </div>
    ));

  return (
    <div className="pickl-dashboard-flow">
      {columns.main.length > 0 && <div className="pickl-dashboard-column">{column(columns.main)}</div>}
      {columns.side.length > 0 && <div className="pickl-dashboard-column">{column(columns.side)}</div>}
      {columns.full.length > 0 && (
        <div className="pickl-dashboard-column pickl-dashboard-column-full">{column(columns.full)}</div>
      )}
    </div>
  );
}
