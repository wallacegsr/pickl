import { NextRequest, NextResponse } from "next/server";
import { clientIp, hit } from "@/lib/rateLimit";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { households, users } from "@/db/schema";
import { signupSchema } from "@/lib/validators";
import { generateToken, hashToken, tokenExpiryDate } from "@/lib/tokens";
import { sendAlreadyRegisteredEmail, sendVerificationEmail } from "@/lib/mail";
import { noAccountsYet, signupOpen } from "@/lib/signupSettings";

/**
 * Said for a new address and for one that already has an account, so this
 * page can't be used to test who has one. The email says which it was.
 */
const CHECK_EMAIL = {
  message:
    "Check your email for a link to finish signing up. If you already have an account, the email will say so.",
};

/** In the background: waiting for it would give the two cases different timings. */
function sendLater(email: Promise<void>) {
  void email.catch((err) => console.error("[mail] sign-up email failed:", err));
}

/**
 * Somebody signed up with an address that is already here. The account isn't
 * touched, whatever password they typed; its owner gets an email.
 */
function greetExisting(user: typeof users.$inferSelect) {
  // Not more than a few an hour to one inbox, however many addresses ask.
  if (!hit(`signup:email:${user.email}`, 3, 60 * 60 * 1000).allowed) return;
  if (user.emailVerified || user.inviteToken) {
    sendLater(sendAlreadyRegisteredEmail(user.email));
    return;
  }
  // Signed up before and never opened the link: send another.
  const token = generateToken();
  db.update(users)
    .set({ verificationToken: hashToken(token), verificationTokenExpires: tokenExpiryDate(24) })
    .where(eq(users.id, user.id))
    .run();
  sendLater(sendVerificationEmail(user.email, token));
}

export async function POST(req: NextRequest) {
  if (!signupOpen()) {
    return NextResponse.json(
      { error: "Sign-up is closed here. Ask the person who runs this Pickl for an invitation." },
      { status: 403 }
    );
  }

  // Ten sign-ups an hour from one address: plenty for a family, and a wall
  // for a script creating accounts to send verification mail at strangers.
  const limit = hit(`signup:${clientIp(req.headers)}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many sign-ups from here. Try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = signupSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const { name, password } = parsed.data;
  const email = parsed.data.email.toLowerCase();

  // Before looking the address up, so both answers take this long.
  const passwordHash = await bcrypt.hash(password, 10);

  const existing = db.select().from(users).where(eq(users.email, email)).get();
  if (existing) {
    greetExisting(existing);
    return NextResponse.json(CHECK_EMAIL);
  }

  const token = generateToken();

  // Bootstrap problem: no admin exists until someone signs up. The very
  // first user ever created automatically becomes admin AND the permanent
  // global admin (isGlobalAdmin is fixed forever at this moment — see
  // src/db/schema.ts).
  const isFirstUser = noAccountsYet();

  // Every self-signup gets its OWN household, and is its admin.
  //
  // The alternative — dropping new signups into an existing household — is
  // the one thing this must not do: signup is open to anyone who can reach
  // the page, so it would hand a stranger the family's calendar. Joining an
  // existing household happens by invitation, which is where someone with
  // authority over that household makes the decision.
  //
  // This also means every account has a household from the moment it exists.
  // A null one reaches no content at all, so an account without it is not a
  // safe default, it is a broken one.
  const householdId = randomUUID();
  db.insert(households)
    .values({ id: householdId, name: `${name}'s household` })
    .run();

  // The first account skips email verification entirely.
  //
  // Otherwise the deployment deadlocks: SMTP is configured from /admin, which
  // requires being logged in, which requires a verification email that an
  // unconfigured (or misconfigured) SMTP server cannot send. The admin would
  // have to go digging in container logs for the link.
  //
  // It costs nothing in security. Verification proves control of an address,
  // which matters when an account is joining an existing household — there is
  // someone to impersonate and an admin to mislead. For the very first account
  // on an empty deployment there is neither: whoever reaches signup first
  // becomes the global admin either way, and an attacker who got there first
  // would simply verify their own address. See SECURITY.md — the real control
  // is creating this account yourself before exposing the app.
  db.insert(users)
    .values({
      id: randomUUID(),
      householdId,
      name,
      email,
      passwordHash,
      emailVerified: isFirstUser ? new Date() : null,
      verificationToken: isFirstUser ? null : hashToken(token),
      verificationTokenExpires: isFirstUser ? null : tokenExpiryDate(24),
      // Admin of their own household either way: the first user because the
      // deployment needs one, everyone else because it is their household.
      role: "admin",
      isGlobalAdmin: isFirstUser,
    })
    .run();

  if (isFirstUser) {
    return NextResponse.json({
      message:
        "Admin account created. You can log in now — no email verification needed for the first account. Set up email under Back of House once you are in.",
    });
  }
  sendLater(sendVerificationEmail(email, token));
  return NextResponse.json(CHECK_EMAIL);
}
