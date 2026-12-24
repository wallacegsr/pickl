"use client";

import { useEffect, useState } from "react";
import { Check, CloudOff, LogIn } from "lucide-react";
import { formatPlanDate, useBrowserLocale } from "@/components/plan/PlanDate";
import type { Link } from "@/lib/shoppingOutbox";

/** How long "Back online" stays. */
const BACK_MS = 5_000;

/** "10:42", with the day in front if it wasn't today: this may be last night's list. */
function clockTime(at: number, locale: string): string {
  const then = new Date(at);
  const today = then.toDateString() === new Date().toDateString();
  return then.toLocaleString(locale, {
    ...(today ? {} : { weekday: "short", day: "numeric", month: "short" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Back to this list afterwards. Only drawn in the browser, once the server has said so. */
function signInHref(): string {
  return `/login?${new URLSearchParams({ next: window.location.pathname + window.location.search })}`;
}

/**
 * Whether what is on screen is live, said only when it isn't: how old this
 * copy is, that it can still be used, and when it is back to normal. Nothing
 * at all the rest of the time, which is nearly always.
 *
 * It goes last in the panel and sticks to the bottom of the screen, so it can
 * be seen from anywhere in the list and coming or going moves nothing: a row
 * that slides down as a thumb lands on it is the wrong thing ticked.
 */
export default function ListStatus({
  link,
  asOf,
  unsent,
  backAt,
  endsEarly,
}: {
  link: Link;
  asOf: number | null;
  unsent: boolean;
  backAt: number | null;
  /** The last day a saved copy has, when the list asked for goes on past it. */
  endsEarly: string | null;
}) {
  const locale = useBrowserLocale() ?? "en";
  // Which reconnection has had its moment.
  const [greeted, setGreeted] = useState(backAt);
  useEffect(() => {
    if (backAt === greeted) return;
    const timer = setTimeout(() => setGreeted(backAt), BACK_MS);
    return () => clearTimeout(timer);
  }, [backAt, greeted]);

  const away = link === "unreachable";
  return (
    <div className="pickl-shop-note">
      {/* Always mounted, so a screen reader hears it change. */}
      <div role="status">
        {away && (
          <p>
            <CloudOff size={18} aria-hidden="true" />
            <span>
              <strong>Can&rsquo;t reach Pickl.</strong> {asOf !== null && `List as of ${clockTime(asOf, locale)}. `}
              {unsent
                ? "Your changes are kept here and sent when it’s back."
                : "You can still tick things off; they’re sent when it’s back."}
              {endsEarly &&
                ` This copy stops at ${formatPlanDate(endsEarly, locale, { weekday: "short", day: "numeric", month: "short" })}.`}
            </span>
          </p>
        )}
        {link === "ok" && backAt !== null && backAt !== greeted && !unsent && (
          <p>
            <Check size={18} aria-hidden="true" />
            <span>Back online, and up to date.</span>
          </p>
        )}
      </div>
      <div role="alert">
        {link === "signed-out" && (
          <p>
            <LogIn size={18} aria-hidden="true" />
            <span>
              <strong>You&rsquo;ve been signed out.</strong> <a href={signInHref()}>Sign in</a>{" "}
              {unsent ? "to send the changes you’ve made here." : "to carry on with this list."}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
