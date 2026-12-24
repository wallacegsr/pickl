import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requestedWeek } from "@/lib/dates";
import { viewerToday } from "@/lib/viewerToday";
import { buildShoppingList, shoppingListSupport } from "@/lib/shoppingList";
import { requestedRange, weekRange } from "@/lib/shoppingDates";
import { listExtrasBetween } from "@/lib/shoppingExtras";
import { resolvePlanContext } from "@/lib/planContext";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The list for `?from=&to=`, or else for the week `?week=` is in.
 *
 * A list on screen asks for this every few seconds, which is how a tick on one
 * phone reaches another. `?have=` is the version it was last given; if nothing
 * has changed since, the answer is an empty 204. The version is made from the
 * list itself rather than counted up by whatever writes to it, so everything
 * that can change a list is covered: a tick, the plan, an edited recipe,
 * something Home Assistant added.
 *
 * `?account=` is who the page asking was opened by. If someone else has signed
 * in since, from another tab, that page has no business showing their list.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const account = req.nextUrl.searchParams.get("account");
  if (account && account !== session.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const range =
    requestedRange(req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to")) ??
    weekRange(requestedWeek(req.nextUrl.searchParams.get("week"), await viewerToday()));
  const scopeParam = req.nextUrl.searchParams.get("scope");
  const targetUserId = req.nextUrl.searchParams.get("userId");

  const resolved = resolvePlanContext(session.user, scopeParam, targetUserId, "read");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const days = buildShoppingList(
    resolved.context.householdId,
    range,
    resolved.context.scope,
    resolved.context.userId
  );

  const list = {
    ...range,
    scope: resolved.context.scope,
    userId: resolved.context.userId || null,
    days,
    extras: listExtrasBetween(resolved.context, range),
    // For the Combined view and the cupboard group, which the browser works
    // out itself (src/lib/shoppingCombine.ts): household-wide, so the same
    // for every calendar's list.
    ...shoppingListSupport(resolved.context.householdId),
  };
  const version = createHash("sha256").update(JSON.stringify(list)).digest("base64url").slice(0, 22);
  if (req.nextUrl.searchParams.get("have") === version) {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }
  return NextResponse.json({ ...list, version }, { headers: NO_STORE });
}
