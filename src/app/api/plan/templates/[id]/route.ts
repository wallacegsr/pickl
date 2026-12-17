import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { deleteTemplate, resolveTemplateAccess } from "@/lib/planWeek";

/**
 * DELETE /api/plan/templates/[id] — forgets a saved week. Needs the right to
 * change the calendar it belongs to; the meals it was once applied to stay
 * on the plan, since applying a template only ever wrote ordinary meals.
 */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await props.params;

  const access = resolveTemplateAccess(session.user, id, "write");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

  deleteTemplate(access.template, session.user.id);
  return NextResponse.json({ ok: true });
}
