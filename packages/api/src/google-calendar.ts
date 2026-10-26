import { schema, type Database } from "@adulting/database";
import { CALENDAR_SCOPES, type CalendarScope, type DefaultCalendar } from "@adulting/validation";
import { APIError } from "better-auth/api";
import { and, asc, eq } from "drizzle-orm";
import type { Auth } from "./auth";
import type { CalendarEventBody, CalendarEventTarget, CalendarProvider, CalendarWriteOutcome } from "./calendar-sync";
import { emailFromIdToken } from "./id-token";

/** Better Auth stores the scopes Google granted comma-joined, adding each new consent's to the old. */
const grantedScopes = (stored: string | null) => new Set(stored?.split(",").map((scope) => scope.trim()) ?? []);

/** The calendar scopes Google didn't grant: the user can untick each on the consent screen. */
export function missingCalendarScopes(stored: string | null): CalendarScope[] {
  const granted = grantedScopes(stored);
  return CALENDAR_SCOPES.filter((scope) => !granted.has(scope));
}

/**
 * Whether a Connected Account is used for calendars: a Google account granted every calendar scope, while
 * Google Calendar is switched on.
 */
export function usedForCalendars(account: { providerId: string; scope: string | null }, googleCalendarEnabled: boolean) {
  return googleCalendarEnabled && account.providerId === "google" && missingCalendarScopes(account.scope).length === 0;
}

type LinkSocialBody = { provider: string; scopes?: string[]; additionalParams?: Record<string, string> };

/**
 * Checks a `link-social` request's extra scopes before Better Auth sends the user to the provider. Only
 * Google's calendar scopes may be asked for, and only while Google Calendar is switched on; such a
 * request asks for offline access with a fresh consent, so Google hands back a refresh token every time.
 * Returns the body to use, or undefined to leave a plain sign-in link untouched.
 */
export function checkCalendarLinkRequest<T extends LinkSocialBody>(body: T, googleCalendarEnabled: boolean): T | undefined {
  if (!body.scopes?.length) return undefined;
  const calendarScopes: readonly string[] = CALENDAR_SCOPES;
  if (body.provider !== "google" || !body.scopes.every((scope) => calendarScopes.includes(scope))) {
    throw new APIError("BAD_REQUEST", {
      code: "SCOPES_NOT_ALLOWED",
      message: "Only Google Calendar's scopes can be requested.",
    });
  }
  if (!googleCalendarEnabled) {
    throw new APIError("FORBIDDEN", { code: "GOOGLE_CALENDAR_DISABLED", message: "Google Calendar isn't available yet." });
  }
  return { ...body, additionalParams: { ...body.additionalParams, access_type: "offline", prompt: "consent" } };
}

export type OwnedCalendar = { id: string; name: string; primary: boolean };

export type CalendarConnection = {
  /** The Better Auth account id of the Google account. */
  accountId: string;
  email: string | null;
  /** Calendar scopes left unticked at consent; connecting again asks for them. */
  missingScopes: CalendarScope[];
  /** The calendars the account owns, or null when they can't be listed: scopes missing, or Google refused the tokens. */
  calendars: OwnedCalendar[] | null;
};

export type CalendarConnections = {
  /** Google accounts connected for calendars, including ones whose consent left a calendar scope out. */
  accounts: CalendarConnection[];
  defaultCalendar: DefaultCalendar | null;
};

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
async function ownedCalendars(auth: Auth, userId: string, accountId: string): Promise<OwnedCalendar[] | null> {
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

  return calendars.sort(
    (a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

async function googleAccounts(db: Database, userId: string) {
  return db
    .select()
    .from(schema.authAccount)
    .where(and(eq(schema.authAccount.userId, userId), eq(schema.authAccount.providerId, "google")))
    // eslint-disable-next-line no-restricted-syntax -- Better Auth's table has no seq; id breaks ties.
    .orderBy(asc(schema.authAccount.createdAt), asc(schema.authAccount.id));
}

/** The user's Google accounts connected for calendars, each with its owned calendars, and their default calendar. */
export async function listCalendarConnections(db: Database, auth: Auth, userId: string): Promise<CalendarConnections> {
  // Accounts the user has been through "Connect Google Calendar" with, granting at least one calendar scope.
  const accounts = (await googleAccounts(db, userId))
    .map((account) => ({ account, missingScopes: missingCalendarScopes(account.scope) }))
    .filter(({ missingScopes }) => missingScopes.length < CALENDAR_SCOPES.length);
  const [defaultCalendar] = await db
    .select({ accountId: schema.defaultCalendar.accountId, calendarId: schema.defaultCalendar.calendarId })
    .from(schema.defaultCalendar)
    .where(eq(schema.defaultCalendar.userId, userId));

  return {
    accounts: await Promise.all(
      accounts.map(async ({ account, missingScopes }) => ({
        accountId: account.id,
        email: await emailFromIdToken(account.idToken, auth.options.secret),
        missingScopes,
        calendars: missingScopes.length > 0 ? null : await ownedCalendars(auth, userId, account.id),
      })),
    ),
    defaultCalendar: defaultCalendar ?? null,
  };
}

/**
 * Makes `choice` the user's default calendar, if it's one they own on one of their Google accounts
 * connected for calendars. Returns false, saving nothing, when it isn't.
 */
export async function setDefaultCalendar(db: Database, auth: Auth, userId: string, choice: DefaultCalendar): Promise<boolean> {
  const account = (await googleAccounts(db, userId)).find((candidate) => candidate.id === choice.accountId);
  if (!account || !usedForCalendars(account, true)) return false;
  const calendars = await ownedCalendars(auth, userId, account.id);
  if (!calendars?.some((calendar) => calendar.id === choice.calendarId)) return false;

  await db
    .insert(schema.defaultCalendar)
    .values({ userId, ...choice })
    .onConflictDoUpdate({ target: schema.defaultCalendar.userId, set: choice });
  return true;
}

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
