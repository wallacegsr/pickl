import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { confirmPassword } from "@/lib/confirmPassword";
import { qrModules, qrPath } from "@/lib/qr";
import { otpauthUri } from "@/lib/totp";
import { beginTwoFactor } from "@/lib/twoFactor";
import { currentPasswordSchema } from "@/lib/validators";

/**
 * First step of turning on two-factor sign-in: a new secret, as text and as a
 * QR code to scan. Nothing changes about signing in until PUT
 * /api/preferences/two-factor confirms a code made from it.
 *
 * Self-service only, like everything under /api/preferences.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = currentPasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const confirmed = await confirmPassword(session.user.id, parsed.data.currentPassword);
  if (!confirmed.ok) return NextResponse.json({ error: confirmed.error }, { status: confirmed.status });

  const secret = beginTwoFactor(session.user.id);
  if (!secret) {
    return NextResponse.json({ error: "Two-factor sign-in is already on." }, { status: 409 });
  }
  const modules = qrModules(otpauthUri(secret, confirmed.user.email));
  return NextResponse.json(
    { secret, qr: { size: modules.length, path: qrPath(modules) } },
    { headers: { "Cache-Control": "no-store" } }
  );
}
