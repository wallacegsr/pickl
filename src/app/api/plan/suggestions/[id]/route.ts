import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { householdScope } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import { acceptSuggestion, dismissSuggestion, getSuggestion } from "@/lib/suggestions";
import { viewerToday } from "@/lib/viewerToday";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), items: z.array(z.number().int().min(0)).max(100) }),
  z.object({ action: z.literal("dismiss") }),
]);

/**
 * Accepts or turns down an assistant's suggestion. Whoever may change the
 * calendar it is for may do either; anyone else gets the 404 that anything
 * unseen gets.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await props.params;

  const householdId = householdScope(session.user);
  const suggestion = householdId ? getSuggestion(householdId, id) : undefined;
  const calendarUser = suggestion?.scope === "private" ? suggestion.userId : null;
  if (!suggestion || !resolvePlanContext(session.user, suggestion.scope, calendarUser, "read").ok) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const write = resolvePlanContext(session.user, suggestion.scope, calendarUser, "write");
  if (!write.ok) return NextResponse.json({ error: write.error }, { status: write.status });
  if (suggestion.status !== "pending") {
    return NextResponse.json({ error: "This suggestion has already been dealt with." }, { status: 409 });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  if (parsed.data.action === "dismiss") {
    dismissSuggestion(suggestion, session.user.id);
    logAuditEntry({
      userId: session.user.id,
      action: "suggestion_dismiss",
      scope: write.context.scope,
      targetUserId: write.context.scope === "private" ? write.context.userId : null,
      notes: `from ${suggestion.source}`,
    });
    return NextResponse.json({ ok: true, planned: 0 });
  }

  const planned = acceptSuggestion({
    suggestion,
    indices: parsed.data.items,
    actingUserId: session.user.id,
    today: await viewerToday(),
  });
  return NextResponse.json({ ok: true, planned });
}
