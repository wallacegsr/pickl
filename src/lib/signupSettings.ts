import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, SIGNUP_SETTINGS_ID, users } from "@/db/schema";

/** What the operator chose under Back of House. Open unless they closed it. */
export function signupsClosed(): boolean {
  return Boolean(
    db
      .select({ closed: appSettings.signupsClosed })
      .from(appSettings)
      .where(eq(appSettings.id, SIGNUP_SETTINGS_ID))
      .get()?.closed
  );
}

export function setSignupsClosed(closed: boolean, userId: string): void {
  const values = { signupsClosed: closed, updatedAt: new Date(), updatedByUserId: userId };
  db.insert(appSettings)
    .values({ id: SIGNUP_SETTINGS_ID, ...values })
    .onConflictDoUpdate({ target: appSettings.id, set: values })
    .run();
}

export function noAccountsYet(): boolean {
  return !db.select({ id: users.id }).from(users).limit(1).get();
}

/**
 * Whether a stranger may create an account right now. Always yes while there
 * are none: the first one is how a new deployment gets its administrator, and
 * nobody could reopen sign-up without it. Invitations are not affected.
 */
export function signupOpen(): boolean {
  return !signupsClosed() || noAccountsYet();
}
