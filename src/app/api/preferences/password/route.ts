import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";
import { passwordChangeSchema } from "@/lib/validators";
import { logAuditEntry } from "@/lib/audit";
import { confirmPassword } from "@/lib/confirmPassword";
import { issueReturnPass, twoFactorOn } from "@/lib/twoFactor";

/**
 * Changes the logged-in user's own password.
 *
 * Self-service only: always `session.user.id`, no id accepted from the client
 * and no admin override. Requires the current password even though the
 * session is already authenticated; see confirmPassword.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const userId = session.user.id;
  const confirmed = await confirmPassword(userId, parsed.data.currentPassword);
  if (!confirmed.ok) {
    return NextResponse.json({ error: confirmed.error }, { status: confirmed.status });
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  // passwordChangedAt ends every session issued before now — other devices
  // are signed out on their next request. This device signs straight back in
  // with the new password (see PasswordSettingsPanel), so it stays put.
  db.update(users)
    .set({ passwordHash, passwordChangedAt: new Date(), resetTokenHash: null, resetTokenExpires: null })
    .where(eq(users.id, userId))
    .run();

  // Records that a change happened — never any password material.
  logAuditEntry({
    userId,
    action: "password_change",
    targetUserId: userId,
    notes: "Changed own password",
  });

  return NextResponse.json({
    message: "Password changed.",
    // So signing straight back in doesn't stop to ask for a code.
    returnPass: twoFactorOn(confirmed.user) ? issueReturnPass(userId) : undefined,
  });
}
