import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { confirmPassword } from "@/lib/confirmPassword";
import { codeBlocked, codeFailed, codeSucceeded } from "@/lib/loginLimits";
import { confirmTwoFactor, turnOffTwoFactor } from "@/lib/twoFactor";
import { currentPasswordSchema, twoFactorCodeSchema } from "@/lib/validators";

/** Turns two-factor sign-in on, given a code from the app that scanned the setup QR code. */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;

  const parsed = twoFactorCodeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  if (codeBlocked(userId)) {
    return NextResponse.json({ error: "Too many wrong codes. Wait fifteen minutes and try again." }, { status: 429 });
  }
  const recoveryCodes = confirmTwoFactor(userId, parsed.data.code);
  if (!recoveryCodes) {
    codeFailed(userId);
    return NextResponse.json(
      { error: "That code isn't right. Check that your phone's clock is set automatically, and try the next one." },
      { status: 400 }
    );
  }
  codeSucceeded(userId);
  logAuditEntry({ userId, targetUserId: userId, action: "two_factor_enable", notes: "Turned on two-factor sign-in" });
  return NextResponse.json({ recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Turns it off. Takes the password but no code, on purpose: a phone that was
 * lost while this device is still signed in is a common way to end up here.
 */
export async function DELETE(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.user.id;

  const parsed = currentPasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const confirmed = await confirmPassword(userId, parsed.data.currentPassword);
  if (!confirmed.ok) return NextResponse.json({ error: confirmed.error }, { status: confirmed.status });

  turnOffTwoFactor(userId);
  logAuditEntry({ userId, targetUserId: userId, action: "two_factor_disable", notes: "Turned off two-factor sign-in" });
  return NextResponse.json({ ok: true });
}
