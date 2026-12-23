import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { confirmPassword } from "@/lib/confirmPassword";
import { replaceRecoveryCodes } from "@/lib/twoFactor";
import { currentPasswordSchema } from "@/lib/validators";

/** Makes ten new recovery codes; the old ones stop working. */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;

  const parsed = currentPasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const confirmed = await confirmPassword(userId, parsed.data.currentPassword);
  if (!confirmed.ok) return NextResponse.json({ error: confirmed.error }, { status: confirmed.status });

  const recoveryCodes = replaceRecoveryCodes(userId);
  if (!recoveryCodes) {
    return NextResponse.json({ error: "Two-factor sign-in is off." }, { status: 409 });
  }
  logAuditEntry({
    userId,
    targetUserId: userId,
    action: "two_factor_recovery_codes",
    notes: "Made new recovery codes",
  });
  return NextResponse.json({ recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
}
