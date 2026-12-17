import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { shoppingListBulkSchema } from "@/lib/validators";
import { setOnHandMany } from "@/lib/shoppingList";
import { resolvePlanContext } from "@/lib/planContext";
import { suspensionError } from "@/lib/households";

/**
 * Ticks many shopping-list lines (and extras) at once — one item of the
 * Combined view, which is every line behind "3 onions".
 *
 * Exactly the rules of PUT /api/shopping-list, which ticks one: read access
 * to the calendar is enough, because a shopping checklist is not a plan edit;
 * a suspended household is still frozen. All of it is written in one
 * transaction or none of it is.
 */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = shoppingListBulkSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }
  const { lines, extraIds, onHand, scope, userId } = parsed.data;

  const resolved = resolvePlanContext(session.user, scope, userId, "read");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  // Resolved as "read" on purpose (see above), so the write-mode suspension
  // check resolvePlanContext would do has to be made here.
  const suspended = suspensionError(resolved.context.householdId);
  if (suspended) {
    return NextResponse.json({ error: suspended.error }, { status: suspended.status });
  }

  const updated = setOnHandMany(resolved.context, lines, extraIds, onHand, session.user.id);
  return NextResponse.json({ onHand, ...updated });
}
