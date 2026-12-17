import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { suspensionError } from "@/lib/households";
import { deleteStaple } from "@/lib/pantryStaples";
import { householdScope } from "@/lib/permissions";

type Params = { params: Promise<{ id: string }> };

/**
 * Removes a staple; the lines it covered go back on every list, with whatever
 * ticks they had, since a staple never wrote any. Any member, as for adding
 * (see ../route.ts). Another household's id is "not found".
 */
export async function DELETE(_req: NextRequest, props: Params) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) {
    return NextResponse.json({ error: "This account is not part of a household." }, { status: 403 });
  }
  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const removed = deleteStaple(householdId, (await props.params).id);
  if (!removed) return NextResponse.json({ error: "Not found" }, { status: 404 });
  logAuditEntry({ userId: session.user.id, action: "pantry_staple_delete", notes: removed.name });
  return NextResponse.json({ deleted: true, id: removed.id });
}
