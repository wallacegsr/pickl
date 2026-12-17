import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePlanContext } from "@/lib/planContext";
import { listTemplates, saveTemplate } from "@/lib/planWeek";
import { planTemplateCreateSchema, calendarOwnerParam } from "@/lib/validators";

/**
 * Saved weeks ("templates") for one calendar: the household's, or a private
 * plan. Whoever may see the calendar may list them; saving needs the right
 * to change it, as applying and deleting do.
 *
 * GET  ?scope=&userId= (or targetUserId=)  → { templates: [{ id, name, mealCount, createdAt, updatedAt }] }
 * POST { scope, userId?, name, weekOf }    → { template, replaced }
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const params = req.nextUrl.searchParams;
  const resolved = resolvePlanContext(
    session.user,
    params.get("scope"),
    params.get("userId") || params.get("targetUserId"),
    "read"
  );
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  return NextResponse.json({ templates: listTemplates(resolved.context) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = planTemplateCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const body = parsed.data;

  const resolved = resolvePlanContext(session.user, body.scope, calendarOwnerParam(body), "write");
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  const result = saveTemplate({
    context: resolved.context,
    name: body.name,
    weekOf: body.weekOf,
    actingUserId: session.user.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(
    { template: result.template, replaced: result.replaced },
    { status: result.replaced ? 200 : 201 }
  );
}
