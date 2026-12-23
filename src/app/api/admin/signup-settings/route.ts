import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { isPlatformAdmin } from "@/lib/permissions";
import { setSignupsClosed } from "@/lib/signupSettings";
import { signupSettingsSchema } from "@/lib/validators";

/**
 * Whether strangers may create accounts on this deployment. The operator's
 * alone: a household admin decides who joins their household, by invitation.
 */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user || !isPlatformAdmin(session.user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = signupSettingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }
  const { closed } = parsed.data;
  setSignupsClosed(closed, session.user.id);
  logAuditEntry({
    userId: session.user.id,
    action: "signup_settings",
    notes: closed ? "Closed sign-up" : "Opened sign-up",
  });
  return NextResponse.json({ closed });
}
