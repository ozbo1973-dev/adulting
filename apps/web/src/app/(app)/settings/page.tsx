import {
  enabledCalendarProviders,
  getHouseholdDetails,
  getPreferences,
  getSupportAccess,
  listCalendarConnections,
  listSignInMethods,
} from "@adulting/api";
import { PageContent } from "@/components/app-shell/page-content";
import { PageHeader } from "@/components/app-shell/page-header";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { PreferencesForm } from "@/components/profile/preferences-form";
import { ProfileForm } from "@/components/profile/profile-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarSettings } from "@/components/settings/calendar-settings";
import { HouseholdSettings } from "@/components/settings/household-settings";
import { SignInMethods } from "@/components/settings/sign-in-methods";
import { NotDuringSupportAccess } from "@/components/settings/not-during-support-access";
import { SupportAccessSettings } from "@/components/settings/support-access-settings";
import { connectErrorMessage } from "@/lib/social-providers";
import { getAuth, getSocialProviders } from "@/server/auth";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import { requireSession, viewingAs } from "@/server/session";

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const session = await requireSession();
  const { user, caller } = session;
  // An Administrator using Support Access can't change how the user signs in or who is in their Household.
  const viewing = viewingAs(session) !== null;
  const { error, calendar } = await searchParams;
  const { BETTER_AUTH_SECRET, googleCalendarEnabled, outlookCalendarEnabled } = getServerEnv();
  const switches = { googleCalendarEnabled, outlookCalendarEnabled };
  const calendarProviders = enabledCalendarProviders(switches);
  const [methods, preferences, calendars, householdDetails, supportAccess] = await Promise.all([
    listSignInMethods(getDb(), BETTER_AUTH_SECRET, user.id, switches),
    getPreferences(getDb(), user.id),
    // Asks each provider for its connected accounts' calendars, so only while some provider's are switched on.
    calendarProviders.length > 0 ? listCalendarConnections(getDb(), getAuth(), user.id, switches) : undefined,
    getHouseholdDetails(getDb(), caller),
    getSupportAccess(getDb(), user.id),
  ]);

  return (
    <PageContent>
      <PageHeader title="Settings" />
      {/* While viewing, the browser's time zone is the Administrator's, not the user's. */}
      {!viewing && <DefaultTimeZone timeZone={preferences.timeZone} />}
      <Card role="region" aria-labelledby="settings-profile">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-profile" className="text-lg">
              Profile
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ProfileForm profile={{ id: user.id, name: user.name, email: user.email }} />
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="settings-preferences">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-preferences" className="text-lg">
              Preferences
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {/* Keyed on the saved values so the form resets to them after a save, or once the default time zone lands. */}
          <PreferencesForm
            key={JSON.stringify(preferences)}
            preferences={preferences}
            canChangeHouseholdSettings={caller.role === "owner"}
          />
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="settings-household">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-household" className="text-lg">
              Household
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <HouseholdSettings details={householdDetails} timeZone={preferences.timeZone} canChangePeople={!viewing} />
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="settings-calendars">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-calendars" className="text-lg">
              Calendars
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {calendars ? (
            <CalendarSettings
              connections={calendars}
              providers={calendarProviders}
              justConnected={calendar === "connected"}
              canConnect={!viewing}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Google Calendar and Outlook calendars are coming soon: you&apos;ll be able to add Appointments to a
              calendar you own. Until then, each Appointment can be downloaded as an .ics file.
            </p>
          )}
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="settings-sign-in">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-sign-in" className="text-lg">
              Sign-in
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {viewing ? (
            <NotDuringSupportAccess what="change the password, email, Connected Accounts or 2FA" />
          ) : (
            <SignInMethods
              methods={methods}
              providers={getSocialProviders()}
              email={user.email}
              initialError={connectErrorMessage(typeof error === "string" ? error : undefined)}
            />
          )}
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="settings-support-access">
        <CardHeader>
          <CardTitle>
            <h2 id="settings-support-access" className="text-lg">
              Support Access
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {viewing ? (
            <NotDuringSupportAccess what="switch Support Access on or off" />
          ) : (
            <SupportAccessSettings endsAt={supportAccess.endsAt} timeZone={preferences.timeZone} />
          )}
        </CardContent>
      </Card>
    </PageContent>
  );
}
