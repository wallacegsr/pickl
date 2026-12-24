import { makeHousehold } from "@/test/database";
import assert from "node:assert/strict";
import { before, it, mock } from "node:test";
import { eq } from "drizzle-orm";
import { OAuth2Client } from "google-auth-library";
import { db } from "@/db";
import { GOOGLE_OAUTH_SETTINGS_ID, googleOauthSettings, users } from "@/db/schema";
import { upsertAccount, upsertTarget } from "@/lib/calendar/accounts";
import { getAccessTokenForAccount } from "@/lib/calendar/googleOAuth";
import { buildCalendarPanelState } from "@/lib/calendar/panelState";
import { getOverlayEvents } from "@/lib/calendar/read";
import { ReauthRequiredError } from "@/lib/calendar/types";
import { encrypt } from "@/lib/crypto";

/** What Google answers when asked for an access token. */
let reply: { error: string; error_description?: string };

/** Word for word what it says once a sign-in has expired or been revoked. */
const REVOKED = { error: "invalid_grant", error_description: "Token has been expired or revoked." };

before(() => {
  db.insert(googleOauthSettings)
    .values({
      id: GOOGLE_OAUTH_SETTINGS_ID,
      clientId: "test.apps.googleusercontent.com",
      clientSecretEncrypted: encrypt("test"),
      enabled: true,
    })
    .run();
  // Only Google's reply is made up. Turning it into an error is still the
  // library's job, because the shape of that error is what Pickl reads.
  const transporter = Object.getPrototypeOf(new OAuth2Client().transporter) as OAuth2Client["transporter"];
  const request = transporter.request;
  mock.method(transporter, "request", function (this: typeof transporter, options: Parameters<typeof request>[0]) {
    return request.call(this, {
      ...options,
      fetchImplementation: async () => Response.json(reply, { status: 400 }),
    });
  });
});

const connect = (userId: string) =>
  upsertAccount({ userId, refreshToken: "test", accountEmail: "kim@example.test", scopes: "" });

it("asks for a reconnect once Google has expired or revoked a sign-in", async () => {
  const account = connect((await makeHousehold()).userId);
  for (const refusal of [REVOKED, { error: "invalid_grant" }]) {
    reply = refusal;
    await assert.rejects(getAccessTokenForAccount(account), ReauthRequiredError);
  }
});

it("passes on any other failure as Google worded it", async () => {
  const account = connect((await makeHousehold()).userId);
  reply = { error: "invalid_request", error_description: "Missing a parameter." };
  await assert.rejects(getAccessTokenForAccount(account), (err: Error) => {
    assert.ok(!(err instanceof ReauthRequiredError));
    assert.equal(err.message, "Google authentication failed: Missing a parameter.");
    return true;
  });
});

it("says so on the plan and in Preferences, until it is reconnected", async () => {
  const { userId } = await makeHousehold();
  const { id: accountId } = connect(userId);
  upsertTarget({
    userId,
    accountId,
    scope: "private",
    calendarId: "primary",
    calendarName: "Kim",
    includeDetail: false,
    enabled: true,
  });
  db.update(users).set({ showCalendarOverlay: true }).where(eq(users.id, userId)).run();

  reply = REVOKED;
  const onPlan = await getOverlayEvents({
    viewerUserId: userId,
    scope: "private",
    planOwnerUserId: userId,
    week: "2026-12-23",
    timeZone: "UTC",
  });
  assert.equal(onPlan.status, "reauth");
  assert.match(
    buildCalendarPanelState(userId).accountError ?? "",
    /\(Token has been expired or revoked\)\. Reconnect your Google account/
  );

  connect(userId);
  assert.equal(buildCalendarPanelState(userId).accountError, null);
});
