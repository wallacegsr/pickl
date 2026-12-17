import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { suspensionError } from "@/lib/households";
import { addStaple, listStaples } from "@/lib/pantryStaples";
import { householdScope } from "@/lib/permissions";
import { pantryStapleSchema } from "@/lib/validators";

/**
 * "Always in the cupboard": the household's pantry staples.
 *
 * Any member may manage them. That mirrors the shopping list's own write
 * rule — anyone who can see a list may tick it and add to it — and every
 * member has a list the staples apply to (the household's, and their own
 * private one). An admin-only rule would leave the person actually doing the
 * shopping unable to say "we always have salt". Adding and removing are
 * audited, since a staple quietly takes lines off everyone's list.
 */

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) {
    return NextResponse.json({ error: "This account is not part of a household." }, { status: 403 });
  }
  return NextResponse.json({ staples: listStaples(householdId) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) {
    return NextResponse.json({ error: "This account is not part of a household." }, { status: 403 });
  }
  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const parsed = pantryStapleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const result = addStaple(householdId, parsed.data.name, session.user.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  if (result.created) {
    logAuditEntry({ userId: session.user.id, action: "pantry_staple_add", notes: result.staple.name });
  }
  // 200 rather than 201 when it was already there: the same food under
  // another name ("Olive oil" / "extra virgin olive oil") is one staple.
  return NextResponse.json(result.staple, { status: result.created ? 201 : 200 });
}
