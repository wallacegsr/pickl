import { randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";
import { generateToken, hashToken } from "@/lib/tokens";
import { base32Decode, base32Encode, verifyTotp } from "@/lib/totp";

/**
 * Two-factor sign-in: a six-digit code from an authenticator app, asked for
 * after the right password. Each person turns it on for themselves.
 *
 * Losing the phone is the case that has to work, so there are three ways back
 * in: a recovery code, turning it off from a device that is still signed in,
 * and `scripts/reset-two-factor.mjs` for whoever runs the server.
 */

const SECRET_BYTES = 20;
const RECOVERY_CODES = 10;

type TwoFactorColumns = Pick<
  typeof users.$inferSelect,
  "totpSecretEncrypted" | "totpEnabledAt" | "totpRecoveryCodes"
>;

export function twoFactorOn(user: TwoFactorColumns): boolean {
  return Boolean(user.totpEnabledAt && user.totpSecretEncrypted);
}

function storedHashes(user: TwoFactorColumns): string[] {
  try {
    const parsed: unknown = JSON.parse(user.totpRecoveryCodes ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === "string") : [];
  } catch {
    return [];
  }
}

export function recoveryCodesLeft(user: TwoFactorColumns): number {
  return twoFactorOn(user) ? storedHashes(user).length : 0;
}

function secretOf(user: TwoFactorColumns): Buffer | null {
  if (!user.totpSecretEncrypted) return null;
  try {
    return base32Decode(decrypt(user.totpSecretEncrypted));
  } catch (err) {
    // NEXTAUTH_SECRET changed since it was stored. Recovery codes are hashed
    // rather than encrypted, so they still work.
    console.error("[two-factor] could not read a stored secret:", err);
    return null;
  }
}

/** Sixteen base32 characters, 80 random bits: too many to guess even from a stolen hash. */
function makeRecoveryCode(): string {
  return base32Encode(randomBytes(10)).toLowerCase().match(/.{4}/g)!.join("-");
}

/** However it was typed or pasted: case, spaces and dashes don't matter. */
function recoveryHash(code: string): string {
  return hashToken(code.toLowerCase().replace(/[^a-z2-7]/g, ""));
}

function makeRecoveryCodes(): { codes: string[]; stored: string } {
  const codes = Array.from({ length: RECOVERY_CODES }, makeRecoveryCode);
  return { codes, stored: JSON.stringify(codes.map(recoveryHash)) };
}

function load(userId: string) {
  return db.select().from(users).where(eq(users.id, userId)).get();
}

/**
 * Starts setting up: stores a new secret that does nothing until a code from
 * it is confirmed, so an abandoned setup never locks anyone out. Null when
 * two-factor is already on.
 */
export function beginTwoFactor(userId: string): string | null {
  const secret = base32Encode(randomBytes(SECRET_BYTES));
  const { changes } = db
    .update(users)
    .set({ totpSecretEncrypted: encrypt(secret), totpLastStep: null, totpRecoveryCodes: null })
    .where(and(eq(users.id, userId), isNull(users.totpEnabledAt)))
    .run();
  return changes > 0 ? secret : null;
}

/** Turns it on once a code proves the app has the secret. Returns the recovery codes, this once. */
export function confirmTwoFactor(userId: string, code: string): string[] | null {
  const user = load(userId);
  if (!user || user.totpEnabledAt) return null;
  const secret = secretOf(user);
  const step = secret && verifyTotp(secret, code);
  if (!step) return null;
  const { codes, stored } = makeRecoveryCodes();
  db.update(users)
    .set({ totpEnabledAt: new Date(), totpLastStep: step, totpRecoveryCodes: stored })
    .where(eq(users.id, userId))
    .run();
  return codes;
}

/** Replaces every recovery code. Null when two-factor is off. */
export function replaceRecoveryCodes(userId: string): string[] | null {
  const user = load(userId);
  if (!user || !twoFactorOn(user)) return null;
  const { codes, stored } = makeRecoveryCodes();
  db.update(users).set({ totpRecoveryCodes: stored }).where(eq(users.id, userId)).run();
  return codes;
}

export function turnOffTwoFactor(userId: string): void {
  db.update(users)
    .set({ totpSecretEncrypted: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null })
    .where(eq(users.id, userId))
    .run();
}

/**
 * Checks what someone typed at the second step, and spends it: a code from
 * the app or a recovery code works once. Null when it is neither.
 */
export function checkSecondFactor(userId: string, given: string): "app" | "recovery" | null {
  return db.transaction((tx) => {
    const user = tx.select().from(users).where(eq(users.id, userId)).get();
    if (!user || !twoFactorOn(user)) return null;

    const secret = secretOf(user);
    const step = secret && verifyTotp(secret, given, { lastStep: user.totpLastStep });
    if (step) {
      const { changes } = tx
        .update(users)
        .set({ totpLastStep: step })
        .where(and(eq(users.id, userId), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))))
        .run();
      return changes > 0 ? "app" : null;
    }

    const hashes = storedHashes(user);
    const hash = recoveryHash(given);
    if (!hashes.includes(hash)) return null;
    tx.update(users)
      .set({ totpRecoveryCodes: JSON.stringify(hashes.filter((h) => h !== hash)) })
      .where(eq(users.id, userId))
      .run();
    return "recovery";
  });
}

/**
 * A pass that stands in for the code once, within a minute.
 *
 * Changing a password ends every session, this device's included, and the
 * page signs straight back in with the new one. That would stop to ask for a
 * code from someone who proved who they were a second ago, so the route that
 * changed the password hands back one of these. In memory, like the limiter,
 * and on globalThis so the route that makes one and the sign-in that takes it
 * share it.
 */
const PASS_MS = 60_000;

declare global {
  var __picklReturnPasses: Map<string, { hash: string; expires: number }> | undefined;
}
const passes = (globalThis.__picklReturnPasses ??= new Map());

export function issueReturnPass(userId: string): string {
  const pass = generateToken();
  passes.set(userId, { hash: hashToken(pass), expires: Date.now() + PASS_MS });
  return pass;
}

export function redeemReturnPass(userId: string, pass: string): boolean {
  const held = passes.get(userId);
  if (!pass || !held || held.hash !== hashToken(pass)) return false;
  passes.delete(userId);
  return held.expires > Date.now();
}
