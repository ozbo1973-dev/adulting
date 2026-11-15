"use client";

import type { CalendarConnection, CalendarConnections } from "@adulting/api";
import { CALENDAR_SCOPES, defaultCalendarSchema, type CalendarProviderId, type CalendarScope } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { NotDuringSupportAccess } from "@/components/settings/not-during-support-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";

/** What each calendar scope lets Adulting do, for explaining one left out at the provider's consent screen. */
const scopeAbilities: Record<CalendarScope, string> = {
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly": "see your list of calendars",
  "https://www.googleapis.com/auth/calendar.events.owned": "add events to calendars you own",
  "Calendars.ReadWrite": "add events to your calendars",
  offline_access: "keep your calendar up to date while you're away",
};

/** Each provider's name, and what its calendars are called. */
const providerWords: Record<CalendarProviderId, { company: string; calendar: string }> = {
  google: { company: "Google", calendar: "Google Calendar" },
  microsoft: { company: "Microsoft", calendar: "Outlook calendar" },
};

const accountName = (account: CalendarConnection) => account.email ?? `${providerWords[account.provider].company} account`;

/** "Google Calendar or Outlook calendar", for the providers switched on. */
const calendarNames = (providers: CalendarProviderId[]) => providers.map((provider) => providerWords[provider].calendar).join(" or ");

/**
 * Calendar connections and the default calendar, on the providers switched on. Connecting sends the user to the
 * provider for its calendar scopes; it sends them back to /settings?calendar=connected.
 */
export function CalendarSettings({
  connections,
  providers,
  justConnected,
  canConnect,
}: {
  connections: CalendarConnections;
  /** The providers whose calendars are switched on, in the order their buttons appear. */
  providers: CalendarProviderId[];
  /** Back from a provider's consent screen, so an account without calendar access is worth explaining. */
  justConnected: boolean;
  /** Connecting adds a Connected Account, which an Administrator using Support Access can't. */
  canConnect: boolean;
}) {
  const { submit, error, setError, pending: saving, saved } = useApiAction();
  const [connecting, setConnecting] = useState<CalendarProviderId>();
  const pending = saving || connecting !== undefined;
  const usable = connections.accounts.filter((account) => account.calendars !== null);
  // Every calendar that can be the default; each select option's value is its index here.
  const choices = usable.flatMap((account) =>
    (account.calendars ?? []).map((calendar) => ({ accountId: account.accountId, calendarId: calendar.id })),
  );
  const indexOf = (accountId: string, calendarId: string) =>
    choices.findIndex((choice) => choice.accountId === accountId && choice.calendarId === calendarId);
  const { defaultCalendar } = connections;
  const defaultIndex = defaultCalendar ? indexOf(defaultCalendar.accountId, defaultCalendar.calendarId) : -1;

  async function connect(provider: CalendarProviderId) {
    setConnecting(provider);
    setError(undefined);
    // Navigates away to the provider; a failure comes back to /settings as ?error=, shown under Sign-in.
    const { error } = await authClient.linkSocial({
      provider,
      scopes: [...CALENDAR_SCOPES[provider]],
      callbackURL: "/settings?calendar=connected",
      errorCallbackURL: "/settings",
    });
    if (error) {
      setConnecting(undefined);
      setError(error.message ?? `Couldn't connect ${providerWords[provider].calendar}. Try again.`);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const index = String(new FormData(event.currentTarget).get("defaultCalendar") ?? "");
    const choice = choices[Number(index)] ?? { accountId: "", calendarId: "" };
    await submit(defaultCalendarSchema, choice, (json) => getApiClient().api.v1.calendars.default.$put({ json }));
  }

  return (
    <div className="flex flex-col gap-4">
      {connections.accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Connect {calendarNames(providers)} to add Appointments to a calendar you own. The account also becomes a way
          to sign in.
        </p>
      ) : (
        <Card className="gap-0 py-0 shadow-none">
          <ul className="flex flex-col divide-y">
            {connections.accounts.map((account) => (
              <li key={account.accountId} className="flex flex-col gap-1 p-3">
                <span className="text-sm font-medium">
                  {accountName(account)}{" "}
                  <span className="font-normal text-muted-foreground">({providerWords[account.provider].calendar})</span>
                </span>
                <AccountStatus account={account} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {justConnected && connections.accounts.length === 0 && (
        <FormMessage tone="error">
          Adulting wasn&apos;t given access to your calendars, so none were connected. Connect again and allow
          calendar access on the consent screen.
        </FormMessage>
      )}

      {usable.length > 0 && (
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <Label htmlFor="defaultCalendar">Default calendar</Label>
          <div className="flex items-center gap-2">
            <NativeSelect
              id="defaultCalendar"
              name="defaultCalendar"
              defaultValue={defaultIndex === -1 ? "" : String(defaultIndex)}
            >
              <option value="" disabled>
                Choose a calendar
              </option>
              {usable.map((account) => (
                <optgroup key={account.accountId} label={accountName(account)}>
                  {account.calendars?.map((calendar) => (
                    <option key={calendar.id} value={indexOf(account.accountId, calendar.id)}>
                      {calendar.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
            <Button type="submit" disabled={pending}>
              {saving ? "Saving…" : "Save calendar"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            New Appointments are added to this calendar. Only calendars you own are listed.
          </p>
        </form>
      )}

      {canConnect ? (
        <>
          <div className="flex flex-wrap gap-2">
            {providers.map((provider) => (
              <Button key={provider} variant="outline" disabled={pending} onClick={() => connect(provider)}>
                {connecting === provider
                  ? "Redirecting…"
                  : connections.accounts.some((account) => account.provider === provider)
                    ? `Connect another ${providerWords[provider].calendar}`
                    : `Connect ${providerWords[provider].calendar}`}
              </Button>
            ))}
          </div>
          {providers.includes("microsoft") && (
            <p className="text-sm text-muted-foreground">
              Outlook calendars need a personal Microsoft account (Outlook.com, Hotmail or Live); work and school
              accounts aren&apos;t supported yet.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            To disconnect a calendar, remove its account under Sign-in. That removes it as a sign-in method too.
          </p>
        </>
      ) : (
        <NotDuringSupportAccess what="connect or disconnect a calendar" />
      )}

      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Default calendar saved.</FormMessage>}
    </div>
  );
}

function AccountStatus({ account }: { account: CalendarConnection }) {
  const { company } = providerWords[account.provider];
  if (account.missingScopes.length > 0) {
    const abilities = account.missingScopes.map((scope) => scopeAbilities[scope]).join(" or ");
    return (
      <span className="text-sm text-muted-foreground">
        {company} didn&apos;t give Adulting permission to {abilities}. Connect it again and allow calendar access.
      </span>
    );
  }
  if (account.calendars === null) {
    return (
      <span className="text-sm text-muted-foreground">
        {company} stopped accepting Adulting&apos;s access to this account. Connect it again to keep using its calendars.
      </span>
    );
  }
  return (
    <span className="text-sm text-muted-foreground">
      {account.calendars.length === 1 ? "1 calendar you own" : `${account.calendars.length} calendars you own`}
    </span>
  );
}
