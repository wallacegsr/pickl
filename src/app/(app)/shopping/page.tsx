import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import { buildShoppingList, shoppingListSupport } from "@/lib/shoppingList";
import { loadedRange, requestedRange } from "@/lib/shoppingDates";
import { listExtrasBetween } from "@/lib/shoppingExtras";
import { unitsFor } from "@/lib/unitPreference";
import { viewerToday } from "@/lib/viewerToday";
import { requestedWeek } from "@/lib/dates";
import { planHref } from "@/lib/planLinks";
import ShoppingDatesNav from "@/components/shopping/ShoppingDatesNav";
import ShoppingListPanel from "@/components/ShoppingListPanel";
import { Nav, NavItem } from "react-bootstrap";

export const metadata = { title: "Shopping List" };

/**
 * The shopping list on its own screen.
 *
 * It has lived as a dashboard widget on /plan, which is the right home for it
 * at a desk and the wrong one in a shop: the list you are reading while
 * holding a basket should not arrive under a week grid, three other widgets
 * and a page of scrolling. This route is the same panel with nothing above
 * it, and it is what the installed app's "Shopping list" shortcut opens.
 */
export default async function ShoppingPage(
  props: {
    searchParams: Promise<{ week?: string; from?: string; to?: string; scope?: string; userId?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user) redirect("/login");

  const today = (await viewerToday());
  const week = requestedWeek(searchParams.week, today);
  // Dates picked for the list, which needn't be a week; they win over one.
  const range = requestedRange(searchParams.from, searchParams.to);

  if (!householdScope(session.user)) {
    return (
      <div>
        <h2 className="mb-3">Shopping List</h2>
        <p className="text-muted" style={{ maxWidth: "34rem" }}>
          This account administers the deployment rather than belonging to a
          family, so it has no shopping list. Households are under{" "}
          <Link href="/admin">Back of House</Link>.
        </p>
      </div>
    );
  }

  const resolved = resolvePlanContext(
    session.user,
    searchParams.scope,
    searchParams.userId,
    "read"
  );
  if (!resolved.ok) {
    // Same shape as /plan: only ever redirect away from a query string that
    // asked for something else, so a bare /shopping cannot loop.
    if (searchParams.scope || searchParams.userId) redirect("/shopping");
    return (
      <div>
        <h2 className="mb-3">Shopping List</h2>
        <p className="text-muted">{resolved.error}</p>
      </div>
    );
  }

  const { householdId, scope, userId } = resolved.context;
  const loaded = range ?? loadedRange(week, today);
  const days = buildShoppingList(householdId, loaded, scope, userId);
  const showing = range ? { range } : { week };
  const { staples, aisleCorrections } = shoppingListSupport(householdId);

  return (
    <div className="pickl-shop-page">
      <h2 className="mb-1">Shopping List</h2>
      {/* One line: the switches below say the rest ("By meal", "Combined"). */}
      <p className="pickl-shop-intro">
        What your meals need, plus anything you add. Combined sorts it by
        aisle for the shop.
      </p>
      {/* Which plan's list: the same choice the Plan page offers, carried
          between the two by the sidebar links. */}
      <Nav variant="tabs" className="mb-3" activeKey={scope}>
        <NavItem>
          <Link
            href={planHref("/shopping", { ...showing, today, scope: "shared" })}
            className={`nav-link${scope === "shared" ? " active" : ""}`}
            aria-current={scope === "shared" ? "page" : undefined}
          >
            Household
          </Link>
        </NavItem>
        <NavItem>
          <Link
            href={planHref("/shopping", { ...showing, today, scope: "private", userId: session.user.id })}
            className={`nav-link${scope === "private" ? " active" : ""}`}
            aria-current={scope === "private" ? "page" : undefined}
          >
            My Private Plan
          </Link>
        </NavItem>
      </Nav>
      <ShoppingDatesNav week={week} range={range} today={today} scope={scope} userId={userId} />
      <ShoppingListPanel
        week={week}
        range={range}
        today={today}
        scope={scope}
        requestedUserId={searchParams.userId || session.user.id}
        units={unitsFor(session.user.id)}
        initialDays={days}
        initialExtras={listExtrasBetween(resolved.context, loaded)}
        initialStaples={staples}
        initialAisleCorrections={aisleCorrections}
        showStaplesManager
        bare
      />
    </div>
  );
}
