import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requestedWeek } from "@/lib/dates";
import { viewerToday } from "@/lib/viewerToday";
import { shoppingListStatusSchema } from "@/lib/validators";
import { buildShoppingList, setOnHand, shoppingListSupport } from "@/lib/shoppingList";
import { requestedRange, weekRange } from "@/lib/shoppingDates";
import { listExtrasBetween } from "@/lib/shoppingExtras";
import { resolvePlanContext } from "@/lib/planContext";
import { suspensionError } from "@/lib/households";

/** The list for `?from=&to=`, or else for the week `?week=` is in. */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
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

  return NextResponse.json({
    ...range,
    scope: resolved.context.scope,
    userId: resolved.context.userId || null,
    days,
    extras: listExtrasBetween(resolved.context, range),
    // For the Combined view and the cupboard group, which the browser works
    // out itself (src/lib/shoppingCombine.ts): household-wide, so the same
    // for every calendar's list.
    ...shoppingListSupport(resolved.context.householdId),
  });
}

/**
 * Toggles on-hand status for one ingredient line. Checking items off a
 * shopping list is a personal-use checklist, not a plan edit, so this only
 * requires read access to the calendar (matching plan_entries' private-scope
 * access rules), not shared-calendar edit permission.
 */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = shoppingListStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const { date, mealType, recipeId, ingredientText, onHand, scope, userId } = parsed.data;

  const resolved = resolvePlanContext(session.user, scope, userId, "read");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  // This route resolves with mode "read" on purpose — ticking an item off is
  // a personal checklist, not a plan edit — so the suspension check that
  // resolvePlanContext does for writes has to be repeated here.
  const suspended = suspensionError(resolved.context.householdId);
  if (suspended) {
    return NextResponse.json({ error: suspended.error }, { status: suspended.status });
  }

  const updated = setOnHand({
    householdId: resolved.context.householdId,
    scope: resolved.context.scope,
    userId: resolved.context.userId,
    date,
    mealType,
    recipeId,
    ingredientText,
    onHand,
    actingUserId: session.user.id,
  });

  return NextResponse.json(updated);
}
