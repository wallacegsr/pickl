import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { suspensionError } from "@/lib/households";
import { resolvePlanContext } from "@/lib/planContext";
import type { ChangeResult } from "@/lib/shoppingChanges";
import { applyShoppingChanges, type TimedShoppingChange } from "@/lib/shoppingList";
import { shoppingChangeSchema, shoppingChangesSchema } from "@/lib/validators";

/**
 * Changes a shopping list: ticks, and things added or removed by hand, made
 * just now or while the phone had no signal. Answers with what became of each,
 * in the same order (see applyShoppingChanges).
 *
 * Seeing the list is enough to change it. It is a checklist, not the plan, so
 * this needs read access to the calendar rather than permission to edit it.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = shoppingChangesSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const { account, changes, scope, userId } = parsed.data;
  // Changes can wait in a tab while someone else signs in from another. They
  // are the first person's, and don't belong on the second one's list.
  if (account !== session.user.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resolved = resolvePlanContext(session.user, scope, userId, "read");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  // Resolved as "read" on purpose (see above), so the check for a suspended
  // household that a "write" would make has to be made here.
  const suspended = suspensionError(resolved.context.householdId);
  if (suspended) {
    return NextResponse.json({ error: suspended.error }, { status: suspended.status });
  }

  const results = new Array<ChangeResult>(changes.length);
  const valid: { index: number; change: TimedShoppingChange }[] = [];
  changes.forEach((raw, index) => {
    const change = shoppingChangeSchema.safeParse(raw);
    if (change.success) valid.push({ index, change: change.data });
    else results[index] = { status: "refused", error: change.error.issues[0]?.message || "Invalid input" };
  });
  applyShoppingChanges(resolved.context, valid.map((v) => v.change), session.user.id).forEach((result, n) => {
    results[valid[n]!.index] = result;
  });
  return NextResponse.json({ results });
}
