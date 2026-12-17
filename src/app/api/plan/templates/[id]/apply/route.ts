import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { applyTemplate, resolveTemplateAccess } from "@/lib/planWeek";
import { planTemplateApplySchema } from "@/lib/validators";
import { viewerToday } from "@/lib/viewerToday";

/**
 * POST /api/plan/templates/[id]/apply { weekOf } — lays a saved week onto the
 * week containing `weekOf`, in the template's own calendar: empty slots only,
 * today onwards, skipping recipes that are gone or no longer visible there.
 * Repeating meals are written first and never replaced.
 *
 * 200: { placed, occupied, past, unavailable, message }
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await props.params;

  const parsed = planTemplateApplySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const access = resolveTemplateAccess(session.user, id, "write");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

  return NextResponse.json(
    applyTemplate({
      context: access.context,
      template: access.template,
      today: await viewerToday(),
      weekOf: parsed.data.weekOf,
      actingUserId: session.user.id,
    })
  );
}
