// Turns off two-factor sign-in for one account, for someone who has lost both
// their phone and their recovery codes. Needs access to the server on purpose:
// there is no way to do this from inside the app without the person's password.
//
//   docker compose exec <service> node scripts/reset-two-factor.mjs someone@example.com
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import Database from "better-sqlite3";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: node scripts/reset-two-factor.mjs <email>");
  process.exit(1);
}

const databasePath = process.env.DATABASE_PATH || "./data/app.db";
if (!fs.existsSync(databasePath)) {
  console.error(`No database at ${databasePath}. Set DATABASE_PATH.`);
  process.exit(1);
}

const db = new Database(databasePath, { timeout: 10000 });
db.pragma("foreign_keys = ON");
const user = db.prepare("SELECT id, household_id AS householdId, totp_enabled_at AS enabledAt FROM users WHERE email = ?").get(email);
if (!user) {
  console.error(`No account with the address ${email}.`);
  process.exit(1);
}
if (!user.enabledAt) {
  console.log("Two-factor sign-in is already off for that account.");
  process.exit(0);
}

db.transaction(() => {
  db.prepare(
    `UPDATE users SET totp_secret_encrypted = NULL, totp_enabled_at = NULL,
       totp_last_step = NULL, totp_recovery_codes = NULL WHERE id = ?`
  ).run(user.id);
  db.prepare(
    `INSERT INTO audit_log (id, household_id, timestamp, user_id, target_user_id, action, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    user.householdId,
    Math.floor(Date.now() / 1000),
    user.id,
    user.id,
    "two_factor_disable",
    "Turned off from the server with reset-two-factor.mjs"
  );
})();
console.log(`Two-factor sign-in is off for ${email}. Their password alone signs them in now.`);
