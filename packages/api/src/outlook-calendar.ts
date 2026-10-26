import type { CalendarScope } from "@adulting/validation";
import type { Auth } from "./auth";
import { inOfferOrder, type CalendarAccess, type OwnedCalendar } from "./calendar-access";
import type { CalendarEventBody, CalendarEventTarget, CalendarProvider, CalendarWriteOutcome } from "./calendar-sync";

const GRAPH = "https://graph.microsoft.com";

/**
 * Whether Microsoft granted calendar access, from the scopes Better Auth stored comma-joined. Microsoft names Graph's
 * scopes in full ("https://graph.microsoft.com/Calendars.ReadWrite") or not, in any case.
 */
function hasCalendarAccess(stored: string | null) {
  return (stored?.split(",") ?? []).some(
    (scope) => scope.trim().replace(`${GRAPH}/`, "").toLowerCase() === "calendars.readwrite",
  );
}

/**
 * Microsoft's consent is all or nothing, so calendar access is either granted or the account isn't connected for
 * calendars. Offline access comes with every Microsoft consent (Better Auth asks for it at sign-in too); without it
 * a refresh fails, which asks for a reconnect.
 */
const missingCalendarScopes = (stored: string | null): CalendarScope[] => (hasCalendarAccess(stored) ? [] : ["Calendars.ReadWrite"]);

type GraphCalendar = { id: string; name?: string; isDefaultCalendar?: boolean; canEdit?: boolean; owner?: { address?: string } };

type CalendarsPage = { value?: GraphCalendar[]; "@odata.nextLink"?: string };

/**
 * The calendars a Microsoft account owns and can add events to, its default first, then by name: shared calendars
 * (owned by someone else) and read-only ones like Birthdays are left out. The owner is whoever owns the default
 * calendar, which may not be the account's email: Microsoft names an account signed up with another provider's
 * email "outlook_…@outlook.com". Null when Microsoft won't answer for this account.
 */
async function ownedCalendars(auth: Auth, userId: string, account: { id: string; email: string | null }): Promise<OwnedCalendar[] | null> {
  let accessToken: string;
  try {
    ({ accessToken } = await auth.api.getAccessToken({ body: { accountId: account.id, userId } }));
  } catch {
    return null;
  }

  const listed: GraphCalendar[] = [];
  let next: string | undefined = `${GRAPH}/v1.0/me/calendars?$select=id,name,isDefaultCalendar,canEdit,owner`;
  while (next) {
    let page: CalendarsPage;
    try {
      const res = await fetch(next, { headers: { authorization: `Bearer ${accessToken}` } });
      if (!res.ok) return null;
      page = (await res.json()) as CalendarsPage;
    } catch {
      // Microsoft unreachable: shown as needing a reconnect rather than failing the whole Settings page.
      return null;
    }
    listed.push(...(page.value ?? []));
    next = page["@odata.nextLink"];
  }

  const ownerOf = (calendar: GraphCalendar | undefined) => calendar?.owner?.address?.toLowerCase();
  const owner = ownerOf(listed.find((calendar) => calendar.isDefaultCalendar)) ?? account.email?.toLowerCase();
  return inOfferOrder(
    listed
      .filter((calendar) => calendar.canEdit === true && owner !== undefined && ownerOf(calendar) === owner)
      .map((calendar) => ({ id: calendar.id, name: calendar.name ?? calendar.id, primary: calendar.isDefaultCalendar === true })),
  );
}

/** Outlook's calendar connection: one consent for calendar access, letting the user pick which account. */
export const outlookCalendarAccess: CalendarAccess = {
  name: "Outlook calendar",
  disabledCode: "OUTLOOK_CALENDAR_DISABLED",
  authorizationParams: { prompt: "select_account" },
  missingScopes: missingCalendarScopes,
  connected: hasCalendarAccess,
  ownedCalendars,
};

/** The wall-clock time `instant` is in `timeZone`, as Graph's dateTimeTimeZone takes it: "2026-10-28T09:30:00". */
function wallClockIn(timeZone: string, instant: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}`;
}

/** An Appointment's event as Graph takes it, its times on the wall clock of the Appointment's (IANA) time zone. */
function outlookEvent(body: CalendarEventBody) {
  const time = (instant: Date) => ({ dateTime: wallClockIn(body.timeZone, instant), timeZone: body.timeZone });
  return {
    subject: body.summary,
    body: { contentType: "text", content: body.description ?? "" },
    location: { displayName: body.location ?? "" },
    start: time(body.start),
    end: time(body.end),
  };
}

const calendarEventsUrl = (calendarId: string) => `${GRAPH}/v1.0/me/calendars/${encodeURIComponent(calendarId)}/events`;
const eventUrl = (eventId: string) => `${GRAPH}/v1.0/me/events/${encodeURIComponent(eventId)}`;

/** What Graph's answer to an events request means for the write: 401 is its tokens refused. */
function outcomeOf(res: Response | CalendarWriteOutcome): CalendarWriteOutcome {
  if (typeof res === "string") return res;
  if (res.ok) return "done";
  return res.status === 401 ? "reconnect" : "failed";
}

/**
 * Outlook, through Microsoft Graph, as a calendar provider. Graph picks an event's id, so an event is added with the
 * idempotency key as its `transactionId`: a retry after a lost answer gets back the event the first try added rather
 * than a second one. Once added, the event is updated and deleted by Graph's id. Tokens Better Auth can't get
 * (refused at refresh) ask for a reconnect.
 */
export function outlookCalendarProvider(auth: Auth): CalendarProvider {
  /** Sends an events request for `target`; Graph's answer, or why there wasn't one. */
  async function send(target: CalendarEventTarget, method: string, url: string, body?: unknown) {
    let accessToken: string;
    try {
      ({ accessToken } = await auth.api.getAccessToken({ body: { accountId: target.accountId, userId: target.userId } }));
    } catch {
      return "reconnect" as const;
    }
    try {
      return await fetch(url, {
        method,
        headers: { authorization: `Bearer ${accessToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return "failed" as const;
    }
  }

  return {
    canWrite: (account) => hasCalendarAccess(account.scope),
    async upsertEvent(target, body) {
      const event = outlookEvent(body);
      if (target.providerEventId !== null) {
        const res = await send(target, "PATCH", eventUrl(target.providerEventId), event);
        const outcome = outcomeOf(res);
        if (outcome === "done") return { outcome, providerEventId: target.providerEventId };
        // Anything but gone from the calendar since (deleted there): it's added again below.
        if (typeof res === "string" || res.status !== 404) return { outcome };
      }
      const res = await send(target, "POST", calendarEventsUrl(target.calendarId), { ...event, transactionId: target.idempotencyKey });
      const outcome = outcomeOf(res);
      if (outcome !== "done" || typeof res === "string") return { outcome: outcome === "done" ? "failed" : outcome };
      try {
        const { id } = (await res.json()) as { id?: unknown };
        return typeof id === "string" ? { outcome, providerEventId: id } : { outcome: "failed" };
      } catch {
        return { outcome: "failed" };
      }
    },
    async deleteEvent(target) {
      // Never added, as far as Adulting knows. Graph can't delete by transactionId, so an event an add's lost answer
      // left behind, with no retry since, stays on the calendar.
      if (target.providerEventId === null) return "done";
      const res = await send(target, "DELETE", eventUrl(target.providerEventId));
      // Already gone.
      return typeof res !== "string" && (res.status === 404 || res.status === 410) ? "done" : outcomeOf(res);
    },
  };
}
