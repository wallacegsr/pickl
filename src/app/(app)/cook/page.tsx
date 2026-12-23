import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canViewSharedCalendar, householdScope } from "@/lib/permissions";
import { resolvePlanContext, type PlanContext } from "@/lib/planContext";
import { viewerTimeZone, viewerToday } from "@/lib/viewerToday";
import { minutesInTimeZone, nextMealToCook } from "@/lib/nextMealToCook";

export const metadata = { title: "Cook" };

/**
 * /cook — the phone bar's Cook button.
 *
 * Not a page so much as a question: "what am I making next?". It finds the
 * next planned meal that isn't over yet and sends you straight to that
 * recipe in cook mode (`?cook=1`). Only when nothing is planned does it draw
 * anything, and then it says so and offers the plan and the jar.
 *
 * Which calendars it looks at:
 *  - Arriving from a plan page (the bar carries ?scope / ?userId across, see
 *    navItems.ts), that calendar first, through the same resolver /plan uses.
 *  - Otherwise, and as the fallback when that calendar has nothing coming,
 *    the household plan and then your own private plan; the earliest meal
 *    across the two wins, the household plan on a tie.
 *
 * "Now" is the viewer's clock, not the server's: today from viewerToday(),
 * the time of day in the zone the browser reported. Without that a server on
 * UTC would think a Californian's dinner was over at lunchtime.
 */

export default async function CookPage(props: {
  searchParams: Promise<{ scope?: string; userId?: string }>;
}) {
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;

  if (householdScope(user)) {
    const calendars: PlanContext[] = [];
    const add = (scope: string, userId?: string) => {
      const resolved = resolvePlanContext(user, scope, userId, "read");
      if (resolved.ok) calendars.push(resolved.context);
    };
    if (canViewSharedCalendar(user)) add("shared");
    add("private", user.id);

    const today = await viewerToday();
    const minutesNow = minutesInTimeZone(new Date(), await viewerTimeZone());
    const find = (list: PlanContext[]) =>
      list.length ? nextMealToCook({ viewerId: user.id, calendars: list, today, minutesNow }) : null;

    let next = null;
    if (searchParams.scope) {
      const asked = resolvePlanContext(user, searchParams.scope, searchParams.userId, "read");
      if (asked.ok) next = find([asked.context]);
    }
    next ??= find(calendars);

    if (next) {
      // `entry` names the planned meal, so cook mode can offer to rate that
      // meal rather than log a loose cook. Harmless if the page ignores it.
      redirect(
        `/recipes/${encodeURIComponent(next.recipeId)}?cook=1&entry=${encodeURIComponent(next.planEntryId)}`
      );
    }
  }

  return (
    <div className="py-4" style={{ maxWidth: "34rem" }}>
      <h2 className="mb-3">Nothing planned to cook</h2>
      <p className="text-body-secondary">
        There&apos;s no meal on your plan for the rest of today or the coming
        week. Give the jar a shake, or pick something yourself.
      </p>
      <div className="d-flex flex-wrap gap-2">
        <Link href="/plan" className="btn btn-primary">
          Go to the plan
        </Link>
        <Link href="/recipes" className="btn btn-outline-secondary">
          Browse recipes
        </Link>
      </div>
    </div>
  );
}
