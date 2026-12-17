import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePlanContext } from "@/lib/planContext";
import { pendingCooks } from "@/lib/cookPending";
import { viewerToday } from "@/lib/viewerToday";

/**
 * GET /api/cooks/pending?scope=shared|private&targetUserId=
 *
 * Up to three recent planned meals on that calendar (the last few days
 * before today) that the viewer hasn't recorded yet — what the dashboard's
 * "How was it?" nudge asks about. `{ pending: PendingCook[] }`, newest first.
 *
 * Read access to the calendar is resolvePlanContext's, exactly as /plan
 * applies it; anything it refuses is refused here with its status. A recipe
 * the viewer cannot read is left out by pendingCooks itself.
 *
 * Someone else's private plan (an admin looking at a member's) answers with
 * an empty list rather than an error: the admin may see it, but that dinner
 * was not theirs to rate, and nudging them about it would be odd.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const resolved = resolvePlanContext(session.user, sp.get("scope"), sp.get("targetUserId"), "read");
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  const calendar = resolved.context;
  if (calendar.scope === "private" && calendar.userId !== session.user.id) {
    return NextResponse.json({ pending: [] });
  }

  return NextResponse.json(
    { pending: pendingCooks({ viewerId: session.user.id, calendar, today: await viewerToday() }) },
    // Personal and changes the moment something is rated.
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
