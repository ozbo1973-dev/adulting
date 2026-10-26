import { GOOGLE_CALENDAR_SCOPES, type CalendarScope } from "@adulting/validation";
import type { Auth } from "./auth";
import { inOfferOrder, type CalendarAccess, type OwnedCalendar } from "./calendar-access";
import type { CalendarEventBody, CalendarEventTarget, CalendarProvider, CalendarWriteOutcome } from "./calendar-sync";

/** Better Auth stores the scopes Google granted comma-joined, adding each new consent's to the old. */
const grantedScopes = (stored: string | null) => new Set(stored?.split(",").map((scope) => scope.trim()) ?? []);

/** The calendar scopes Google didn't grant: the user can untick each on the consent screen. */
export function missingCalendarScopes(stored: string | null): CalendarScope[] {
  const granted = grantedScopes(stored);
  return GOOGLE_CALENDAR_SCOPES.filter((scope) => !granted.has(scope));
}

const CALENDAR_LIST_URL = "https://www.googleapis.com/calendar/v3/users/me/calendarList";

type CalendarListPage = {
  items?: { id: string; summary?: string; summaryOverride?: string; accessRole?: string; primary?: boolean }[];
  nextPageToken?: string;
};

/**
 * The calendars a Google account owns, primary first, then by name. Shared and subscribed calendars are
 * left out. The token comes through Better Auth, which refreshes it when it's expiring and saves any
 * rotated refresh token. Null when Google won't answer for this account.
 */
async function ownedCalendars(auth: Auth, userId: string, { id: accountId }: { id: string }): Promise<OwnedCalendar[] | null> {
  let accessToken: string;
  try {
    ({ accessToken } = await auth.api.getAccessToken({ body: { accountId, userId } }));
  } catch {
    return null;
  }

  const calendars: OwnedCalendar[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(CALENDAR_LIST_URL);
    url.searchParams.set("minAccessRole", "owner");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    let page: CalendarListPage;
    try {
      const res = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
      if (!res.ok) return null;
      page = (await res.json()) as CalendarListPage;
    } catch {
      // Google unreachable: shown as needing a reconnect rather than failing the whole Settings page.
      return null;
    }
    for (const item of page.items ?? []) {
      if (item.accessRole !== "owner") continue;
      calendars.push({ id: item.id, name: item.summaryOverride ?? item.summary ?? item.id, primary: item.primary === true });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);

  return inOfferOrder(calendars);
}

/** Google Calendar's connection: its calendar scopes are ticked one by one, and asked for with a fresh consent. */
export const googleCalendarAccess: CalendarAccess = {
  name: "Google Calendar",
  disabledCode: "GOOGLE_CALENDAR_DISABLED",
  // Offline access with a fresh consent, so Google hands back a refresh token every time.
  authorizationParams: { access_type: "offline", prompt: "consent" },
  missingScopes: missingCalendarScopes,
  // At least one calendar scope ticked.
  connected: (stored) => missingCalendarScopes(stored).length < GOOGLE_CALENDAR_SCOPES.length,
  ownedCalendars,
};

const eventsUrl = (calendarId: string, eventId?: string) =>
  `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${eventId === undefined ? "" : `/${encodeURIComponent(eventId)}`}`;

/** An Appointment's event as Google Calendar's API takes it; `status` brings back one that was deleted. */
function googleEvent(eventId: string, body: CalendarEventBody) {
  const time = (instant: Date) => ({ dateTime: instant.toISOString(), timeZone: body.timeZone });
  return {
    id: eventId,
    status: "confirmed",
    summary: body.summary,
    description: body.description ?? undefined,
    location: body.location ?? undefined,
    start: time(body.start),
    end: time(body.end),
  };
}

/** What Google's answer to an events request means for the write: 401 is its tokens refused. */
function outcomeOf(status: number | CalendarWriteOutcome): CalendarWriteOutcome {
  if (typeof status !== "number") return status;
  if (status >= 200 && status < 300) return "done";
  return status === 401 ? "reconnect" : "failed";
}

/**
 * Google Calendar as a calendar provider. An event's idempotency key is its client-supplied id, so a retry finds the
 * event its first try added: inserting it again answers 409, which counts as added, and the event is then updated to
 * match. Tokens Better Auth can't get (refused at refresh) ask for a reconnect.
 */
export function googleCalendarProvider(auth: Auth): CalendarProvider {
  /** Sends an events request for `target`; its status, or why it couldn't be sent. */
  async function send(target: CalendarEventTarget, method: string, url: string, body?: unknown) {
    let accessToken: string;
    try {
      ({ accessToken } = await auth.api.getAccessToken({ body: { accountId: target.accountId, userId: target.userId } }));
    } catch {
      return "reconnect" as const;
    }
    try {
      const res = await fetch(url, {
        method,
        headers: { authorization: `Bearer ${accessToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return res.status;
    } catch {
      return "failed" as const;
    }
  }

  return {
    canWrite: (account) => missingCalendarScopes(account.scope).length === 0,
    async upsertEvent(target, body) {
      const id = target.idempotencyKey;
      const event = googleEvent(id, body);
      const insert = () => send(target, "POST", eventsUrl(target.calendarId), event);
      const update = () => send(target, "PUT", eventsUrl(target.calendarId, id), event);
      const added = target.providerEventId !== null;
      let status = added ? await update() : await insert();
      // Gone from Google since: purged, so it can be inserted again.
      if (added && status === 404) status = await insert();
      // Added by an earlier try whose answer was lost, or deleted by Adulting before (Google keeps the id).
      else if (!added && status === 409) status = await update();
      const outcome = outcomeOf(status);
      return outcome === "done" ? { outcome, providerEventId: id } : { outcome };
    },
    async deleteEvent(target) {
      // By its id even when not known to be added: an insert whose answer was lost may have added it.
      const status = await send(target, "DELETE", eventsUrl(target.calendarId, target.idempotencyKey));
      // Already gone.
      return status === 404 || status === 410 ? "done" : outcomeOf(status);
    },
  };
}
