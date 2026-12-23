import "@/test/database";
import assert from "node:assert/strict";
import { it } from "node:test";
import Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { db } from "@/db";

it("won't run against a database it couldn't update, and leaves it as it was", () => {
  // Something else already made a table the first migration wants to make.
  const file = process.env.DATABASE_PATH!;
  const other = new Database(file);
  other.exec("CREATE TABLE users (id TEXT PRIMARY KEY); INSERT INTO users VALUES ('kept')");

  assert.throws(() => db.get(sql`select 1`), /couldn't update its database/);
  assert.deepEqual(other.prepare("SELECT * FROM users").all(), [{ id: "kept" }]);
  const tables = other.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'recipes'").all();
  assert.deepEqual(tables, []);

  // Put right, the next request carries on without a restart.
  other.exec("DROP TABLE users");
  other.close();
  assert.deepEqual(db.get(sql`select count(*) as n from users`), { n: 0 });
});
