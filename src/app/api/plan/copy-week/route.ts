import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePlanContext } from "@/lib/planContext";
import { copyPreviousWeek } from "@/lib/planWeek";
import { calendarOwnerParam, planCopyWeekSchema } from "@/lib/validators";
import { viewerToday } from "@/lib/viewerToday";

/**
 * "Copy last week": the week before `weekOf`'s week, recipes and notes, laid
 * into this week's EMPTY slots from today on. Nothing already planned is
 * touched, repeating meals included.
 *
 * Body: { scope, userId? | targetUserId?, weekOf }
 * 200: { placed, occupied, past, unavailable, message }
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = planCopyWeekSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;

  const resolved = resolvePlanContext(session.user, body.scope, calendarOwnerParam(body), "write");
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  return NextResponse.json(
    copyPreviousWeek({
      context: resolved.context,
      today: await viewerToday(),
      weekOf: body.weekOf,
      actingUserId: session.user.id,
    })
  );
}
