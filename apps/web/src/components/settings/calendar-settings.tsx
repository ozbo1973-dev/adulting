"use client";

import type { CalendarConnection, CalendarConnections } from "@adulting/api";
import { CALENDAR_SCOPES, defaultCalendarSchema, type CalendarScope } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";

/** What each calendar scope lets Adulting do, for explaining one left unticked at Google's consent screen. */
const scopeAbilities: Record<CalendarScope, string> = {
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly": "see your list of calendars",
  "https://www.googleapis.com/auth/calendar.events.owned": "add events to calendars you own",
};

const accountName = (account: CalendarConnection) => account.email ?? "Google account";

/**
 * Google Calendar connections and the default calendar, while Google Calendar is switched on. Connecting
 * sends the user to Google for the calendar scopes; Google sends them back to /settings?calendar=connected.
 */
export function CalendarSettings({
  connections,
  justConnected,
}: {
  connections: CalendarConnections;
  /** Back from Google's consent screen, so an account without calendar access is worth explaining. */
  justConnected: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState<"connect" | "save">();
  const usable = connections.accounts.filter((account) => account.calendars !== null);
  // Every calendar that can be the default; each select option's value is its index here.
  const choices = usable.flatMap((account) =>
    (account.calendars ?? []).map((calendar) => ({ accountId: account.accountId, calendarId: calendar.id })),
  );
  const indexOf = (accountId: string, calendarId: string) =>
    choices.findIndex((choice) => choice.accountId === accountId && choice.calendarId === calendarId);
  const { defaultCalendar } = connections;
  const defaultIndex = defaultCalendar ? indexOf(defaultCalendar.accountId, defaultCalendar.calendarId) : -1;

  async function connect() {
    setPending("connect");
    setError(undefined);
    // Navigates away to Google; a failure comes back to /settings as ?error=, shown under Sign-in.
    const { error } = await authClient.linkSocial({
      provider: "google",
      scopes: [...CALENDAR_SCOPES],
      callbackURL: "/settings?calendar=connected",
      errorCallbackURL: "/settings",
    });
    if (error) {
      setPending(undefined);
      setError(error.message ?? "Couldn't connect Google Calendar. Try again.");
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const index = String(new FormData(event.currentTarget).get("defaultCalendar") ?? "");
    const parsed = defaultCalendarSchema.safeParse(choices[Number(index)] ?? { accountId: "", calendarId: "" });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setPending("save");
    setError(undefined);
    setSaved(false);
    const res = await getApiClient().api.v1.calendars.default.$put({ json: parsed.data });
    setPending(undefined);
    if (!res.ok) {
      setError("Couldn't save that calendar. Choose one you own and try again.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {connections.accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Connect Google Calendar to add Appointments to a calendar you own. The Google account also becomes a way to
          sign in.
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-md border">
          {connections.accounts.map((account) => (
            <li key={account.accountId} className="flex flex-col gap-1 p-3">
              <span className="text-sm font-medium">{accountName(account)}</span>
              <AccountStatus account={account} />
            </li>
          ))}
        </ul>
      )}

      {justConnected && connections.accounts.length === 0 && (
        <FormMessage tone="error">
          Google didn&apos;t give Adulting access to your calendars, so none were connected. Connect again and tick
          both calendar boxes on Google&apos;s screen.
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
            <Button type="submit" disabled={pending !== undefined}>
              {pending === "save" ? "Saving…" : "Save calendar"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            New Appointments are added to this calendar. Only calendars you own are listed.
          </p>
        </form>
      )}

      <Button variant="outline" className="self-start" disabled={pending !== undefined} onClick={connect}>
        {pending === "connect"
          ? "Redirecting…"
          : connections.accounts.length === 0
            ? "Connect Google Calendar"
            : "Connect another Google Calendar"}
      </Button>
      <p className="text-sm text-muted-foreground">
        To disconnect a calendar, remove its Google account under Sign-in. That removes it as a sign-in method too.
      </p>

      {error && <FormMessage tone="error">{error}</FormMessage>}
      {saved && <FormMessage tone="info">Default calendar saved.</FormMessage>}
    </div>
  );
}

function AccountStatus({ account }: { account: CalendarConnection }) {
  if (account.missingScopes.length > 0) {
    const abilities = account.missingScopes.map((scope) => scopeAbilities[scope]).join(" or ");
    return (
      <span className="text-sm text-muted-foreground">
        Google didn&apos;t give Adulting permission to {abilities}. Connect it again and tick both calendar boxes.
      </span>
    );
  }
  if (account.calendars === null) {
    return (
      <span className="text-sm text-muted-foreground">
        Google stopped accepting Adulting&apos;s access to this account. Connect it again to keep using its calendars.
      </span>
    );
  }
  return (
    <span className="text-sm text-muted-foreground">
      {account.calendars.length === 1 ? "1 calendar you own" : `${account.calendars.length} calendars you own`}
    </span>
  );
}
