"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Scope } from "@/db/schema";
import DaysBar from "@/components/plan/DaysBar";
import { formatPlanDateRange, useBrowserLocale } from "@/components/plan/PlanDate";
import { planHref, weekName } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";

/**
 * The plan's week, and the way to another one. The dates open a calendar: any
 * day in it goes to that day's week.
 *
 * Above the widgets rather than in the Meal plan one, for the same reason as
 * the Household / Private tabs: it decides what every widget shows, and must
 * not go when one of them is hidden.
 */
export default function WeekNav({
  week,
  today,
  scope,
  userId,
}: {
  /** The Sunday of the week on screen. */
  week: string;
  today: string;
  scope: Scope;
  userId?: string;
}) {
  const router = useRouter();
  const locale = useBrowserLocale();
  const picker = useRef<HTMLInputElement>(null);
  const [jumping, startJump] = useTransition();

  const href = (date: string) => planHref("/plan", { week: date, today, scope, userId });
  const name = weekName(week, today);
  const isThisWeek = name === "This week";
  const end = shiftDate(week, 6);

  function openPicker() {
    try {
      picker.current?.showPicker();
    } catch {
      // A browser without it still has the two steps.
      picker.current?.focus();
    }
  }

  return (
    <DaysBar
      label="Week"
      previous={{ href: href(shiftDate(week, -7)), label: "Previous week" }}
      next={{ href: href(shiftDate(week, 7)), label: "Following week" }}
      name={name}
      detail={locale ? formatPlanDateRange(week, end, locale) : `${week} – ${end}`}
      datesTitle="Go to a date"
      onDates={openPicker}
      home={isThisWeek ? null : { href: href(today), label: "This week" }}
      loading={jumping}
    >
      {/* Only its calendar is ever seen, opened by the button above it. */}
      <input
        ref={picker}
        type="date"
        className="pickl-weeknav-picker"
        tabIndex={-1}
        aria-hidden="true"
        value={isThisWeek ? today : week}
        onChange={(e) => {
          const date = e.target.value;
          if (date) startJump(() => router.push(href(date), { scroll: false }));
        }}
      />
    </DaysBar>
  );
}
