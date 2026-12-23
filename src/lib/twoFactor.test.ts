import { makeHousehold } from "@/test/database";
import assert from "node:assert/strict";
import { after, before, it, mock } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { base32Decode, stepAt, totpCode } from "@/lib/totp";
import {
  beginTwoFactor,
  checkSecondFactor,
  confirmTwoFactor,
  issueReturnPass,
  recoveryCodesLeft,
  redeemReturnPass,
  replaceRecoveryCodes,
  turnOffTwoFactor,
  twoFactorOn,
} from "@/lib/twoFactor";

// Held still, so a code can't go out of date halfway through a test.
before(() => mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 }));
after(() => mock.timers.reset());

const load = (id: string) => db.select().from(users).where(eq(users.id, id)).get()!;

/** The code the app shows `ahead` steps from now. */
const codeFrom = (secret: string, ahead = 0) => totpCode(base32Decode(secret), stepAt(Date.now()) + ahead);

async function withTwoFactor() {
  const { userId } = await makeHousehold();
  const secret = beginTwoFactor(userId)!;
  const recovery = confirmTwoFactor(userId, codeFrom(secret))!;
  return { userId, secret, recovery };
}

it("does nothing until a code from the app is confirmed", async () => {
  const { userId } = await makeHousehold();
  const secret = beginTwoFactor(userId)!;
  assert.equal(twoFactorOn(load(userId)), false);
  assert.equal(confirmTwoFactor(userId, "000000"), null);
  assert.equal(twoFactorOn(load(userId)), false);
  assert.equal(confirmTwoFactor(userId, codeFrom(secret))!.length, 10);
  assert.equal(twoFactorOn(load(userId)), true);
});

it("can't be set up again over the top of itself", async () => {
  const { userId } = await withTwoFactor();
  assert.equal(beginTwoFactor(userId), null);
});

it("stores neither the secret nor the recovery codes in the clear", async () => {
  const { userId, secret, recovery } = await withTwoFactor();
  const stored = JSON.stringify(load(userId));
  for (const plain of [secret, ...recovery, ...recovery.map((c) => c.replaceAll("-", ""))]) {
    assert.ok(!stored.includes(plain));
  }
});

it("takes each code from the app once, the one that turned it on included", async () => {
  const { userId, secret } = await withTwoFactor();
  assert.equal(checkSecondFactor(userId, codeFrom(secret)), null);
  assert.equal(checkSecondFactor(userId, codeFrom(secret, 1)), "app");
  assert.equal(checkSecondFactor(userId, codeFrom(secret, 1)), null);
});

it("takes each recovery code once, however it is typed", async () => {
  const { userId, recovery } = await withTwoFactor();
  const typed = ` ${recovery[0]!.toUpperCase().replaceAll("-", " ")} `;
  assert.equal(checkSecondFactor(userId, typed), "recovery");
  assert.equal(checkSecondFactor(userId, recovery[0]!), null);
  assert.equal(recoveryCodesLeft(load(userId)), 9);
});

it("replaces every recovery code", async () => {
  const { userId, recovery } = await withTwoFactor();
  const fresh = replaceRecoveryCodes(userId)!;
  assert.equal(checkSecondFactor(userId, recovery[1]!), null);
  assert.equal(checkSecondFactor(userId, fresh[1]!), "recovery");
});

it("accepts nothing once it is off", async () => {
  const { userId, secret, recovery } = await withTwoFactor();
  turnOffTwoFactor(userId);
  assert.equal(checkSecondFactor(userId, codeFrom(secret, 1)), null);
  assert.equal(checkSecondFactor(userId, recovery[2]!), null);
});

it("honours a return pass once, for its owner, within a minute", () => {
  const pass = issueReturnPass("a");
  assert.equal(redeemReturnPass("b", pass), false);
  assert.equal(redeemReturnPass("a", ""), false);
  assert.equal(redeemReturnPass("a", pass), true);
  assert.equal(redeemReturnPass("a", pass), false);

  const late = issueReturnPass("a");
  mock.timers.tick(60_001);
  assert.equal(redeemReturnPass("a", late), false);
});
