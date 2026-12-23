"use client";

import { useRef, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import NavPending from "@/components/nav/NavPending";

interface Step {
  href: string;
  label: string;
}

/**
 * Which days a page is showing, and the way to others: a step either way, a
 * button on the dates themselves, and a link home once you have left. The
 * plan's is WeekNav; the shopping list's, which can cover any days, is
 * ShoppingDatesNav.
 *
 * The steps are links, so they open in a new tab and work with Back. They
 * come first and never move, so stepping several times is one spot tapped
 * several times.
 */
export default function DaysBar({
  label,
  previous,
  next,
  name,
  detail,
  datesTitle,
  onDates,
  home,
  loading = false,
  children,
}: {
  label: string;
  previous: Step;
  next: Step;
  /** What these days are called: "Next week". */
  name: string;
  detail: string;
  datesTitle: string;
  onDates: () => void;
  /** Back to where the page starts; null when already there. */
  home: Step | null;
  /** A page asked for some other way than these links is on its way. */
  loading?: boolean;
  /** Sits with the dates, under them. */
  children?: ReactNode;
}) {
  const dates = useRef<HTMLButtonElement>(null);
  const step = ({ href, label: text }: Step, icon: ReactNode) => (
    <Link href={href} className="pickl-weeknav-step" aria-label={text} title={text} scroll={false}>
      {icon}
      <NavPending />
    </Link>
  );

  return (
    <nav className={`pickl-weeknav${loading ? " pickl-weeknav-jumping" : ""}`} aria-label={label}>
      {step(previous, <ChevronLeft size={20} aria-hidden="true" />)}
      {step(next, <ChevronRight size={20} aria-hidden="true" />)}
      <span className="pickl-weeknav-where">
        <button ref={dates} type="button" className="pickl-weeknav-dates" onClick={onDates} title={datesTitle}>
          <span className="pickl-weeknav-name">{name}</span>
          <span className="pickl-weeknav-range">
            {detail}
            <CalendarDays size={14} aria-hidden="true" />
          </span>
        </button>
        {children}
      </span>
      {home && (
        <Link
          href={home.href}
          className="btn btn-sm btn-outline-secondary pickl-weeknav-back"
          scroll={false}
          // This link goes once it has done its job; without somewhere else to
          // be, the keyboard would start again from the top of the page.
          onClick={() => dates.current?.focus()}
        >
          {home.label}
          <NavPending />
        </Link>
      )}
      <span role="status" className="visually-hidden">
        {name}, {detail}
      </span>
    </nav>
  );
}
