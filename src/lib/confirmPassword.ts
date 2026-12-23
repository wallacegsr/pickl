import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { clear, hit, isLimited } from "@/lib/rateLimit";

const WRONG_PASSWORDS = 10;
const WINDOW_MS = 15 * 60 * 1000;

type Confirmed =
  | { ok: true; user: typeof users.$inferSelect }
  | { ok: false; error: string; status: number };

/**
 * Asks a signed-in person for their password again before something that
 * decides who can get into the account: the password itself, the email
 * address, two-factor sign-in. An unattended open session should not be
 * enough to take the account over.
 *
 * Wrong answers are counted, or that same open session would be a place to
 * guess the password with none of the sign-in page's limits.
 */
export async function confirmPassword(userId: string, password: string): Promise<Confirmed> {
  const key = `confirm-password:${userId}`;
  if (isLimited(key, WRONG_PASSWORDS)) {
    return { ok: false, error: "Too many wrong passwords. Wait fifteen minutes and try again.", status: 429 };
  }
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return { ok: false, error: "Unauthorized", status: 401 };
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    hit(key, WRONG_PASSWORDS, WINDOW_MS);
    return { ok: false, error: "Current password is incorrect.", status: 400 };
  }
  clear(key);
  return { ok: true, user };
}
