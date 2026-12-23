"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Form } from "react-bootstrap";
import type { Scope } from "@/db/schema";
import DaysBar from "@/components/plan/DaysBar";
import { formatPlanDateRange, useBrowserLocale } from "@/components/plan/PlanDate";
import { useShoppingDays } from "@/components/shopping/useShoppingView";
import Sheet from "@/components/ui/Sheet";
import { planHref, weekName, weeksFromNow } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";
import {
  MAX_SHOPPING_DAYS,
  nextSevenDays,
  rangeLength,
  requestedRange,
  weekRange,
  type DateRange,
} from "@/lib/shoppingDates";

/**
 * The Shopping page's version of the plan's week bar. It steps by the week
 * too, so the two pages move together, but a shop doesn't have to run Sunday
 * to Saturday: tapping the dates chooses any others, and from there the steps
 * are as long as the choice was — a fortnight at a time for a fortnightly shop.
 */
export default function ShoppingDatesNav({
  week,
  range,
  today,
  scope,
  userId,
}: {
  /** The Sunday of the week on screen, when it is a week. */
  week: string;
  /** The dates picked, when they were. */
  range: DateRange | null;
  today: string;
  scope: Scope;
  userId?: string;
}) {
  const router = useRouter();
  const locale = useBrowserLocale();
  const [days] = useShoppingDays();
  const [choosing, setChoosing] = useState(false);
  const [jumping, startJump] = useTransition();

  const weekHref = (date: string) => planHref("/shopping", { week: date, today, scope, userId });
  const rangeHref = (to: DateRange) => planHref("/shopping", { range: to, today, scope, userId });
  const dates = ({ from, to }: DateRange) => (locale ? formatPlanDateRange(from, to, locale) : `${from} – ${to}`);

  const isThisWeek = !range && weeksFromNow(week, today) === 0;
  const nextSeven = isThisWeek && days === "next7";
  const shown = range ?? (nextSeven ? nextSevenDays(today) : weekRange(week));
  const length = rangeLength(shown);
  const lengthText = length === 1 ? "1 day" : `${length} days`;
  const moved = (by: number) => ({ from: shiftDate(shown.from, by), to: shiftDate(shown.to, by) });

  return (
    <>
      <DaysBar
        label="Dates"
        previous={
          range
            ? { href: rangeHref(moved(-length)), label: length === 1 ? "The day before" : `The ${lengthText} before` }
            : { href: weekHref(shiftDate(week, -7)), label: "Previous week" }
        }
        next={
          range
            ? { href: rangeHref(moved(length)), label: length === 1 ? "The day after" : `The ${lengthText} after` }
            : { href: weekHref(shiftDate(week, 7)), label: "Following week" }
        }
        name={range ? dates(range) : nextSeven ? "Next 7 days" : weekName(week, today)}
        detail={range ? lengthText : dates(shown)}
        datesTitle="Choose dates"
        onDates={() => setChoosing(true)}
        home={isThisWeek ? null : { href: weekHref(today), label: "This week" }}
        loading={jumping}
      />
      {choosing && (
        <ChooseDatesSheet
          // This week's list starts with what is still to be cooked.
          initial={isThisWeek ? nextSevenDays(today) : shown}
          onClose={() => setChoosing(false)}
          onChoose={(chosen) => {
            setChoosing(false);
            startJump(() => router.push(rangeHref(chosen), { scroll: false }));
          }}
        />
      )}
    </>
  );
}

function ChooseDatesSheet({
  initial,
  onClose,
  onChoose,
}: {
  initial: DateRange;
  onClose: () => void;
  onChoose: (range: DateRange) => void;
}) {
  const [{ from, to }, setDraft] = useState(initial);
  // Null while a date is half typed.
  const range = requestedRange(from, to);
  const length = range && rangeLength({ from, to });
  const tooLong = length !== null && length > MAX_SHOPPING_DAYS;
  const backwards = length !== null && length < 1;

  function changeFrom(next: string) {
    // Past the last day, the whole choice moves along rather than turning
    // inside out: "from Thursday" next month still means about as many days.
    const moves = range && !backwards && requestedRange(next, next) && next > to;
    setDraft({ from: next, to: moves ? shiftDate(next, rangeLength({ from, to }) - 1) : to });
  }

  return (
    <Sheet
      show
      title="Choose dates"
      subtitle={length === null || backwards ? undefined : length === 1 ? "1 day" : `${length} days`}
      onClose={onClose}
      onAction={() => range && onChoose(range)}
      actionLabel="Show"
      footerActionLabel="Show this list"
      actionDisabled={!range || tooLong || backwards}
    >
      <Form
        className="p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (range && !tooLong && !backwards) onChoose(range);
        }}
      >
        <div className="pickl-shop-dates">
          <Form.Group controlId="shop-from">
            <Form.Label>First day</Form.Label>
            <Form.Control type="date" value={from} onChange={(e) => changeFrom(e.target.value)} />
          </Form.Group>
          <Form.Group controlId="shop-to">
            <Form.Label>Last day</Form.Label>
            <Form.Control
              type="date"
              value={to}
              min={from}
              aria-describedby="shop-dates-note"
              isInvalid={tooLong || backwards}
              onChange={(e) => setDraft({ from, to: e.target.value })}
            />
          </Form.Group>
        </div>
        <Form.Text id="shop-dates-note" role="status" className={tooLong || backwards ? "text-danger" : undefined}>
          {backwards
            ? "The last day is before the first."
            : tooLong
              ? `A list can cover up to ${MAX_SHOPPING_DAYS} days.`
              : "What's planned on these and every day between."}
        </Form.Text>
        {/* Enter submits a form with two fields only if it has a button. */}
        <button type="submit" hidden />
      </Form>
    </Sheet>
  );
}
