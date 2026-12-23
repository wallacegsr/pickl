"use client";

import { useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { Scope } from "@/db/schema";
import NavPending from "@/components/nav/NavPending";
import { formatPlanDateRange, useBrowserLocale } from "@/components/plan/PlanDate";
import { planHref, weekName } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";

/**
 * Which week the page is showing, and the way to another: a step either way,
 * a date picker behind the dates, and "This week" to come back.
 *
 * Above the widgets rather than in the Meal plan one, for the same reason as
 * the Household / Private tabs: it decides what every widget shows, and must
 * not go when one of them is hidden. On the Shopping page too, which follows
 * the plan to another week and would otherwise have no way back.
 *
 * The steps are links, so they open in a new tab and work with Back. They
 * come first and never move, so stepping several weeks is one spot tapped
 * several times.
 */
export default function WeekNav({
  path,
  week,
  today,
  scope,
  userId,
}: {
  path: "/plan" | "/shopping";
  /** The Sunday of the week on screen. */
  week: string;
  today: string;
  scope: Scope;
  userId?: string;
}) {
  const router = useRouter();
  const locale = useBrowserLocale();
  const picker = useRef<HTMLInputElement>(null);
  const dates = useRef<HTMLButtonElement>(null);
  const [jumping, startJump] = useTransition();

  const href = (date: string) => planHref(path, { week: date, today, scope, userId });
  const name = weekName(week, today);
  const isThisWeek = name === "This week";
  const end = shiftDate(week, 6);
  const range = locale ? formatPlanDateRange(week, end, locale) : `${week} – ${end}`;

  function openPicker() {
    try {
      picker.current?.showPicker();
    } catch {
      // A browser without it still has the two steps.
      picker.current?.focus();
    }
  }

  const step = (days: number, label: string, icon: React.ReactNode) => (
    <Link href={href(shiftDate(week, days))} className="pickl-weeknav-step" aria-label={label} title={label} scroll={false}>
      {icon}
      <NavPending />
    </Link>
  );

  return (
    <nav className={`pickl-weeknav${jumping ? " pickl-weeknav-jumping" : ""}`} aria-label="Week">
      {step(-7, "Previous week", <ChevronLeft size={20} aria-hidden="true" />)}
      {step(7, "Following week", <ChevronRight size={20} aria-hidden="true" />)}
      <span className="pickl-weeknav-where">
        <button ref={dates} type="button" className="pickl-weeknav-dates" onClick={openPicker} title="Go to a date">
          <span className="pickl-weeknav-name">{name}</span>
          <span className="pickl-weeknav-range">
            {range}
            <CalendarDays size={14} aria-hidden="true" />
          </span>
        </button>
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
      </span>
      {!isThisWeek && (
        <Link
          href={href(today)}
          className="btn btn-sm btn-outline-secondary pickl-weeknav-back"
          scroll={false}
          // This link goes once it has done its job; without somewhere else to
          // be, the keyboard would start again from the top of the page.
          onClick={() => dates.current?.focus()}
        >
          This week
          <NavPending />
        </Link>
      )}
      <span role="status" className="visually-hidden">
        {name}, {range}
      </span>
    </nav>
  );
}
