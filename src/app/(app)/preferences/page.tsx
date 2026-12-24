import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { auth } from "@/lib/auth";
import SettingsLayout from "@/components/SettingsLayout";
import ProfileSettingsPanel from "@/components/ProfileSettingsPanel";
import PasswordSettingsPanel from "@/components/PasswordSettingsPanel";
import TwoFactorPanel from "@/components/TwoFactorPanel";
import AppearanceSettingsPanel from "@/components/AppearanceSettingsPanel";
import CalendarSettingsPanel from "@/components/CalendarSettingsPanel";
import { buildCalendarPanelState } from "@/lib/calendar/panelState";
import { defaultPickerChips, parsePickerChips } from "@/lib/pickerChips";
import { listVisibleTags } from "@/lib/tags";
import { householdScope } from "@/lib/permissions";
import ApiTokensPanel from "@/components/ApiTokensPanel";
import { householdAllowsApi, listApiTokens } from "@/lib/apiTokens";
import { getAppBaseUrl } from "@/lib/appUrl";
import { recoveryCodesLeft, twoFactorOn } from "@/lib/twoFactor";
import { unitsFor } from "@/lib/unitPreference";

export const metadata = { title: "Preferences" };

/**
 * Per-user settings. Available to every signed-in user — deliberately NOT
 * admin-gated, and deliberately self-service only: every panel here acts on
 * the caller's own record, enforced server-side in /api/preferences/*.
 */
export default async function PreferencesPage(
  props: {
    searchParams: Promise<{
      error?: string;
      /** Set by the Google OAuth connect/callback routes. */
      calendarMessage?: string;
      calendarError?: string;
    }>;
  }
) {
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const user = db.select().from(users).where(eq(users.id, session.user.id)).get();
  if (!user) {
    redirect("/login");
  }

  // The caller's OWN calendar connection. Loaded with the session user id
  // and nothing else — there is no admin variant of this view anywhere.
  // Note what is absent: no refresh token, encrypted or otherwise, ever
  // leaves the server.
  const calendarState = buildCalendarPanelState(user.id);

  // What the picker offers with nothing chosen, so the Default option can say
  // which tags that actually means today.
  const householdId = householdScope(session.user);
  const defaultChips = householdId ? defaultPickerChips(session.user, householdId) : [];

  return (
    <div>
      <h2 className="mb-4">Preferences</h2>
      <SettingsLayout
        ariaLabel="Preference sections"
        sections={[
          {
            key: "profile",
            label: "Profile",
            element: (
              <ProfileSettingsPanel
                initial={{
                  name: user.name,
                  email: user.email,
                  pendingEmail: user.pendingEmail,
                }}
                confirmError={searchParams.error}
              />
            ),
          },
          {
            key: "password",
            label: "Password & security",
            element: (
              <>
                <PasswordSettingsPanel />
                <TwoFactorPanel initialOn={twoFactorOn(user)} initialCodesLeft={recoveryCodesLeft(user)} />
              </>
            ),
          },
          {
            key: "calendars",
            label: "Calendars",
            element: (
              <CalendarSettingsPanel
                initialState={calendarState}
                initialMessage={searchParams.calendarMessage}
                initialError={searchParams.calendarError}
              />
            ),
          },
          {
            key: "api",
            label: "API tokens",
            element: (
              <ApiTokensPanel
                initialTokens={listApiTokens(user.id)}
                apiAccess={householdId ? householdAllowsApi(householdId) : false}
                baseUrl={getAppBaseUrl()}
              />
            ),
          },
          {
            key: "appearance",
            label: "Appearance",
            element: (
              <AppearanceSettingsPanel
                userId={user.id}
                savedPreference={user.themePreference}
                savedUnits={unitsFor(user.id)}
                savedShowNutrition={user.showPlanNutrition}
                savedChips={parsePickerChips(user.pickerChips)}
                defaultChips={defaultChips}
                tagSuggestions={listVisibleTags(session.user).map((t) => t.name)}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
