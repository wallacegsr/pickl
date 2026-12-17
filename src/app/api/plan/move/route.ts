import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePlanContext } from "@/lib/planContext";
import { moveEntry } from "@/lib/planWeek";
import { calendarOwnerParam, planMoveSchema } from "@/lib/validators";
import { viewerToday } from "@/lib/viewerToday";

/**
 * Moves one planned recipe, or a slot's note, to another slot of the same
 * calendar — what dragging a meal on the grid, or "Move to…" in the slot
 * picker, sends. Both days must be today or later. See moveEntry for where
 * a moved meal lands and when a move is refused.
 *
 * Body: { scope, userId? | targetUserId?, entryId, toDate, toMealType }
 * 200: { moved: boolean, label }  (moved false: it was already there)
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = planMoveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;

  // "write" also refuses a suspended household (see resolvePlanContext).
  const resolved = resolvePlanContext(session.user, body.scope, calendarOwnerParam(body), "write");
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  const result = moveEntry({
    context: resolved.context,
    today: await viewerToday(),
    entryId: body.entryId,
    toDate: body.toDate,
    toMealType: body.toMealType,
    actingUserId: session.user.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ moved: result.moved, label: result.label });
}
