"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { Button, Table } from "react-bootstrap";
import { ChevronRight, Plus, Star, StickyNote } from "lucide-react";
import { useResizableColumns, type ColumnSpec } from "@/components/plan/useResizableColumns";
import type { MealType } from "@/db/schema";
import { CakeIcon, RepeatIcon } from "@/components/nav/icons";
import NavPending from "@/components/nav/NavPending";
import { planHref, weekName } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";
import type { PlanDayData } from "@/components/PlanView";
import { usePlanContext } from "../PlanContext";
import DayNutrition from "../DayNutrition";
import ExternalEventItem from "../ExternalEventItem";
import PlanDate from "../PlanDate";
import PlanThumb from "../PlanThumb";

const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner"];
const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

/** How many events a day shows before collapsing the rest behind a count. */
const OVERLAY_VISIBLE_LIMIT = 3;

/** The drag payload's type, so a drop from anywhere else is ignored. */
const DRAG_TYPE = "application/x-pickl-plan-entry";

/** Matches the phone breakpoint in globals.css, where the grid becomes day cards. */
const PHONE_QUERY = "(max-width: 767.98px)";

/**
 * Whether this page load has already scrolled to today. Module-level rather
 * than a ref because the grid mounts again on every visit to the page and when
 * the layout is edited, and a second jump after the person has started reading
 * is exactly the "fighting the user" this must not do.
 */
let scrolledToToday = false;

interface DragInfo {
  entryId: string;
  date: string;
  mealType: MealType;
  isNote: boolean;
}


/**
 * The Sunday–Saturday meal grid, including the external-calendar column.
 *
 * Unchanged from the pre-dashboard /plan page apart from where its state
 * comes from. In particular the overlay column still renders from whatever
 * `overlayByDate` currently holds, which is an empty map until the
 * post-paint fetch resolves — the grid is complete on first paint whether or
 * not a calendar is reachable, and a hung provider changes nothing here.
 *
 * A slot shows its recipes (with a cover thumbnail when there is one), or a
 * note ("Eating out") in italics with a note mark, or — when it can still be
 * planned — a quiet "+ Add" that a desk shows only on hover. Meals from today
 * on can be dragged to another slot; meals from today back carry the viewer's
 * own rating ("★ 4"), or a small star to rate them, also shown on hover at a
 * desk so a week of past meals isn't a column of prompts. Recipe quick look
 * asks about the latest unrated meal out loud instead. The requests behind
 * all of this live in PlanView — this component only says what was dropped
 * or tapped.
 */
export default function PlanGridWidget() {
  const {
    week,
    scope,
    requestedUserId,
    days,
    today,
    isEditable,
    openSlotEditor,
    overlayApplies,
    overlay,
    overlayByDate,
    expandedOverlayDates,
    expandOverlayDate,
    collapseOverlayDate,
    moveEntry,
    openRating,
    warmPicker,
  } = usePlanContext();
  const following = shiftDate(week, 7);

  // --- Drag a meal to another slot (desktop) ---------------------------------
  // HTML5 drag-and-drop, so a mouse can move a recipe or a note in one
  // gesture. It is only a shortcut: the slot picker's "Move to…" does the
  // same from a keyboard or a phone, where HTML5 drag does not exist.
  const [drag, setDrag] = useState<DragInfo | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  /** Whether the meal being dragged may land in this slot. */
  function canDropOn(day: PlanDayData, mealType: MealType): boolean {
    if (!drag || !isEditable || day.date < today) return false;
    if (drag.date === day.date && drag.mealType === mealType) return false;
    // A note never lands on recipes (the server refuses it too; see
    // moveEntry in src/lib/planWeek.ts), so say so before the drop.
    if (drag.isNote && day.meals[mealType].recipes.length > 0) return false;
    return true;
  }

  function dragProps(info: DragInfo, label: string) {
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData(DRAG_TYPE, info.entryId);
        // Something a text field or another app can take, too.
        e.dataTransfer.setData("text/plain", label);
        e.dataTransfer.effectAllowed = "move";
        setDrag(info);
      },
      onDragEnd: () => {
        setDrag(null);
        setOverKey(null);
      },
    };
  }

  function dropProps(day: PlanDayData, mealType: MealType) {
    const key = `${day.date}|${mealType}`;
    const allowed = canDropOn(day, mealType);
    return {
      onDragOver: (e: DragEvent) => {
        // Not calling preventDefault is what makes the browser show "no drop".
        if (!allowed || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (overKey !== key) setOverKey(key);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        // Moving onto a chip inside the cell is not leaving it.
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        if (overKey === key) setOverKey(null);
      },
      onDrop: (e: DragEvent) => {
        const entryId = e.dataTransfer.getData(DRAG_TYPE);
        setOverKey(null);
        setDrag(null);
        if (!allowed || !entryId) return;
        e.preventDefault();
        void moveEntry(entryId, day.date, mealType);
      },
      dropClass: drag ? (allowed ? (overKey === key ? " pickl-drop-over" : " pickl-drop-ok") : " pickl-drop-no") : "",
    };
  }

  // --- Phone: today's card into view, once --------------------------------
  // A week of cards is a long scroll, and on a Friday the useful one is
  // sixth. Done once per page load, only on the phone layout, only if the
  // person has not already started scrolling and the card is not already in
  // view — and without animation for anyone who asked for reduced motion.
  const todayRowRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (scrolledToToday) return;
    const row = todayRowRef.current;
    if (!row || !window.matchMedia(PHONE_QUERY).matches) return;
    const frame = window.requestAnimationFrame(() => {
      scrolledToToday = true;
      if (window.scrollY > 80) return;
      const box = row.getBoundingClientRect();
      if (box.top >= 0 && box.bottom <= window.innerHeight) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Day is deliberately the narrowest: it holds "Wednesday" and a date, and
  // every pixel it does not need is a pixel a recipe name can use.
  const columns: ColumnSpec[] = overlayApplies
    ? [
        { key: "day", defaultRatio: 0.13 },
        { key: "breakfast", defaultRatio: 0.2233 },
        { key: "lunch", defaultRatio: 0.2233 },
        { key: "dinner", defaultRatio: 0.2234 },
        { key: "overlay", defaultRatio: 0.2 },
      ]
    : [
        { key: "day", defaultRatio: 0.14 },
        { key: "breakfast", defaultRatio: 0.2866 },
        { key: "lunch", defaultRatio: 0.2867 },
        { key: "dinner", defaultRatio: 0.2867 },
      ];
  const { tableRef, widths, startResize, nudge, reset } =
    useResizableColumns(columns);

  /** The grabber sitting on a column's right-hand edge. */
  const handleFor = (index: number, label: string) =>
    index < columns.length - 1 ? (
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize the ${label} column`}
        tabIndex={0}
        className="pickl-col-resizer"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          startResize(index, e.clientX);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          reset();
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 40 : 12;
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            nudge(index, -step);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            nudge(index, step);
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            reset();
          }
        }}
      />
    ) : null;

  return (
    <div
      className="table-responsive"
      // A mouse or the keyboard arriving here usually means a slot is about
      // to be opened. Not for touch, where it usually means scrolling past.
      onPointerEnter={isEditable ? (e) => e.pointerType === "mouse" && warmPicker() : undefined}
      onFocus={isEditable ? warmPicker : undefined}
    >
      <Table
        ref={tableRef}
        // Fixed layout is what makes the <col> widths authoritative; with the
        // default auto layout the browser re-derives widths from content and
        // a drag appears to do nothing.
        className="align-middle pickl-plan-table pickl-plan-table-fixed"
      >
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={{ width: widths[c.key] }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className="pickl-col-head">
              Day
              {handleFor(0, "Day")}
            </th>
            {MEAL_TYPES.map((mt, i) => (
              <th key={mt} className="pickl-col-head">
                {MEAL_LABELS[mt]}
                {handleFor(i + 1, MEAL_LABELS[mt])}
              </th>
            ))}
            {overlayApplies && (
              <th className="pickl-col-head">
                On your calendar
                <div className="fw-normal small text-body-secondary">
                  Only you see this
                </div>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const isToday = day.date === today;
            // Days gone by are history: dimmed, and their slots can't be
            // opened for editing. Their recipes still link to the recipe.
            const isPast = day.date < today;
            const slotEditable = isEditable && !isPast;
            return (
              <tr
                key={day.date}
                ref={isToday ? todayRowRef : undefined}
                data-today={isToday ? "true" : undefined}
                className={isToday ? "pickl-plan-today" : isPast ? "pickl-plan-past" : undefined}
                title={isPast ? "This day has passed, so its meals can't be changed." : undefined}
              >
                <td className="pickl-plan-daycell">
                  {/* "WED" over "Dec 16" at a desk, where the column is
                      narrow and "Wednesday" wrapped mid-word; the whole name
                      on a phone, where the day heads a card. CSS picks one. */}
                  <span className="pickl-day-short" aria-hidden="true">
                    {day.dayOfWeek.slice(0, 3)}
                  </span>
                  <span className="pickl-day-full">{day.dayOfWeek}</span>
                  <PlanDate date={day.date} className="pickl-day-date" />
                  {isToday && <span className="pickl-today-pill">Today</span>}
                  <DayNutrition day={day} />
                </td>
                {MEAL_TYPES.map((mt) => {
                  const slot = day.meals[mt];
                  const drop = dropProps(day, mt);
                  return (
                    <td
                      key={mt}
                      // Supplies the row label once the header row is hidden
                      // and each cell becomes its own line on a phone.
                      data-label={MEAL_LABELS[mt]}
                      className={`pickl-plan-slotcell${drop.dropClass}`}
                      role={slotEditable ? "button" : undefined}
                      // Focusable, so the slot picker — and its "Move to…" —
                      // can be reached without a mouse.
                      tabIndex={slotEditable ? 0 : undefined}
                      aria-label={slotEditable ? `Edit ${day.dayOfWeek} ${MEAL_LABELS[mt].toLowerCase()}` : undefined}
                      onClick={() => openSlotEditor(day, mt)}
                      onKeyDown={(e) => {
                        if (!slotEditable || e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openSlotEditor(day, mt);
                        }
                      }}
                      onDragOver={drop.onDragOver}
                      onDragLeave={drop.onDragLeave}
                      onDrop={drop.onDrop}
                      style={{ cursor: slotEditable ? "pointer" : "default" }}
                    >
                      {slot.note ? (
                        // Words instead of a recipe: italic with a note mark,
                        // so it never reads as a recipe name or as an
                        // empty slot's "+ Add".
                        <span
                          className="pickl-slot-note"
                          {...(slotEditable
                            ? dragProps(
                                { entryId: slot.note.entryId, date: day.date, mealType: mt, isNote: true },
                                slot.note.text
                              )
                            : {})}
                          title={slotEditable ? "A note, not a recipe. Drag it to another slot to move it." : "A note, not a recipe"}
                        >
                          <StickyNote size={13} aria-hidden="true" className="pickl-slot-chip-icon" />
                          <span className="visually-hidden">Note: </span>
                          {slot.note.text}
                        </span>
                      ) : slot.recipes.length > 0 ? (
                        <div className="pickl-slot-chips">
                          {slot.recipes.map((planned) => (
                            <span key={planned.entryId} className="pickl-slot-item">
                              {/* The recipe opens its page; the rest of the cell
                                  still opens the slot editor, so the click stops
                                  here rather than doing both. */}
                              <Link
                                href={`/recipes/${planned.recipe.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className={`pickl-slot-chip${planned.isDessert ? " pickl-slot-chip-dessert" : ""}`}
                                title={`Open ${planned.recipe.name}${planned.isDessert ? " (dessert)" : ""}${planned.recurring ? " (repeating meal)" : ""}`}
                                {...(slotEditable
                                  ? dragProps(
                                      { entryId: planned.entryId, date: day.date, mealType: mt, isNote: false },
                                      planned.recipe.name
                                    )
                                  : { draggable: false })}
                              >
                                <PlanThumb recipeId={planned.recipe.id} photoId={planned.coverPhotoId} />
                                {planned.isDessert && (
                                  // Colour is never the only signal: the glyph
                                  // says "dessert" to a reader who cannot tell
                                  // these tints apart.
                                  <CakeIcon size={13} className="pickl-slot-chip-icon" />
                                )}
                                {planned.recurring && (
                                  // Decorative like the cake; the words are for
                                  // screen readers, the link's title for a hover.
                                  <>
                                    <RepeatIcon size={13} className="pickl-slot-chip-icon" />
                                    <span className="visually-hidden">Repeating meal: </span>
                                  </>
                                )}
                                {planned.recipe.name}
                              </Link>
                              {/* Today and before: the viewer's own stars, or an
                                  offer to rate. Past days stay closed for
                                  planning, but saying how dinner went is fine. */}
                              {planned.myCook !== undefined &&
                                (planned.myCook?.rating ? (
                                  <button
                                    type="button"
                                    className="pickl-slot-rated"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openRating(day, planned);
                                    }}
                                    aria-label={`You rated ${planned.recipe.name} ${planned.myCook.rating} out of 5. Change it`}
                                    title="Your rating — tap to change it"
                                  >
                                    <Star size={12} aria-hidden="true" fill="currentColor" />
                                    {planned.myCook.rating}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="pickl-slot-rate"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openRating(day, planned);
                                    }}
                                    aria-label={`How was ${planned.recipe.name}?`}
                                    title="How was it? Rate it"
                                  >
                                    <Star size={14} aria-hidden="true" />
                                  </button>
                                ))}
                            </span>
                          ))}
                        </div>
                      ) : slotEditable ? (
                        // The cell itself is the button and carries the
                        // accessible name ("Edit Monday lunch"), so this is
                        // only what a sighted reader sees.
                        <span className="pickl-slot-empty" aria-hidden="true">
                          <Plus size={14} />
                          Add<span className="pickl-slot-empty-meal"> {MEAL_LABELS[mt].toLowerCase()}</span>
                        </span>
                      ) : (
                        <span className="pickl-slot-empty-past">
                          <span className="visually-hidden">Nothing planned</span>
                        </span>
                      )}
                    </td>
                  );
                })}
                {overlayApplies && (
                  <td data-label="On your calendar" className="pickl-plan-slotcell">
                    {/* The scroll container is this div, not the <td>:
                        table cells ignore max-height, so a busy day put
                        on the cell itself would silently grow the row. */}
                    <div className="plan-external-cell">
                      {(() => {
                        const events = overlayByDate.get(day.date) ?? [];
                        if (events.length === 0) {
                          // Not "+ Add" — an empty day on your calendar
                          // is not an unplanned meal, and the two must never
                          // read as the same kind of blank.
                          return <span className="small text-body-secondary">—</span>;
                        }
                        const expanded = expandedOverlayDates.includes(day.date);
                        const shown = expanded
                          ? events
                          : events.slice(0, OVERLAY_VISIBLE_LIMIT);
                        const hidden = events.length - shown.length;
                        return (
                          <>
                            {shown.map((event) => (
                              <ExternalEventItem key={event.id} event={event} />
                            ))}
                            {hidden > 0 && (
                              <Button
                                variant="link"
                                size="sm"
                                className="p-0 small text-decoration-none"
                                onClick={() => expandOverlayDate(day.date)}
                              >
                                +{hidden} more
                              </Button>
                            )}
                            {expanded && events.length > OVERLAY_VISIBLE_LIMIT && (
                              <Button
                                variant="link"
                                size="sm"
                                className="p-0 small text-decoration-none"
                                onClick={() => collapseOverlayDate(day.date)}
                              >
                                Show fewer
                              </Button>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </Table>

      {/* The overlay's failure mode, stated quietly and inline. The grid
          above has already rendered in full by the time this can appear —
          it is a footnote about a missing decoration, not an error. */}
      {overlayApplies && overlay && overlay.status !== "ok" && overlay.message && (
        <div className="small text-body-secondary mb-1">{overlay.message}</div>
      )}

      {/* A phone opens on today, with the week's own controls scrolled off the
          top. Late in the week the way on is wanted here, after Saturday. */}
      <Link
        href={planHref("/plan", { week: following, today, scope, userId: requestedUserId })}
        className="pickl-plan-following d-md-none"
      >
        {weekName(following, today)}
        <ChevronRight size={18} aria-hidden="true" />
        <NavPending />
      </Link>
    </div>
  );
}
