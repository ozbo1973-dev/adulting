import { GOOGLE_CALENDAR_SCOPES } from "@adulting/validation";
import { vi } from "vitest";
import type { createApp } from "./app";
import { cookiesFrom, post } from "./test-helpers";

// Google, faked at `fetch` for the API's tests: its OAuth token endpoint and the parts of the Calendar API Adulting uses.

type App = ReturnType<typeof createApp>;

const signInScopes = ["openid", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/userinfo.profile"];

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export type GoogleCalendar = { id: string; summary: string; accessRole: string; primary?: boolean };

/** An event as Google keeps it: a deleted one stays, cancelled, and its id can't be inserted again. */
export type GoogleEvent = {
  id: string;
  status: "confirmed" | "cancelled";
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime: string; timeZone?: string };
  end?: { dateTime: string; timeZone?: string };
};

/** A Calendar API events request the fake answered. */
export type EventRequest = { method: string; calendarId: string; eventId: string; status: number; token: string };

type Failure = number | "unreachable" | "lost";

const EVENTS_PATH = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/;

/**
 * Stands in for Google: its token endpoint grants whatever scopes the next consent is given, every refresh rotates
 * the refresh token (refusing a stale one), and its Calendar API lists `calendars` and keeps events on them.
 */
export function fakeGoogle() {
  let granted = signInScopes;
  let refreshes = 0;
  let calendars: GoogleCalendar[] = [];
  let expiresIn = 3600;
  let revoked = false;
  let identity = { sub: "google-123", email: "avery@gmail.com", email_verified: true, name: "Avery" };
  // Events requests still to fail: answered with a status, or never reaching Google ("unreachable"), or carried out
  // with the answer lost on the way back ("lost").
  const failures: Failure[] = [];
  const events = new Map<string, GoogleEvent>();
  const eventRequests: EventRequest[] = [];
  const calendarListRequests: URL[] = [];
  const currentRefreshToken = () => `google-refresh-token-${refreshes}`;
  // Who consented shows in the token, so a test can tell whose connection a write went through.
  const accessToken = () => `${identity.sub === "google-123" ? "google" : identity.sub}-access-token-${refreshes}`;
  const bearerOf = (init?: RequestInit) => new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
  const authorized = (init?: RequestInit) => !revoked && bearerOf(init).endsWith(`-access-token-${refreshes}`);

  function eventsResponse(method: string, calendarId: string, eventId: string, body: GoogleEvent | undefined) {
    const key = `${calendarId}/${eventId}`;
    const stored = events.get(key);
    switch (method) {
      case "POST":
        if (stored) return Response.json({ error: { code: 409, message: "The requested identifier already exists." } }, { status: 409 });
        events.set(key, { ...body!, status: "confirmed" });
        return Response.json(events.get(key));
      case "PUT":
        if (!stored) return Response.json({ error: { code: 404 } }, { status: 404 });
        events.set(key, { ...body!, id: eventId, status: body!.status ?? "confirmed" });
        return Response.json(events.get(key));
      case "DELETE":
        if (!stored || stored.status === "cancelled") return Response.json({ error: { code: 410 } }, { status: 410 });
        events.set(key, { ...stored, status: "cancelled" });
        return new Response(null, { status: 204 });
      default:
        return new Response("method not allowed", { status: 405 });
    }
  }

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.href === "https://oauth2.googleapis.com/token") {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        if (revoked || body.get("refresh_token") !== currentRefreshToken()) {
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }
        refreshes += 1;
        return Response.json({
          access_token: accessToken(),
          refresh_token: currentRefreshToken(),
          expires_in: expiresIn,
          scope: granted.join(" "),
          token_type: "Bearer",
        });
      }
      // A fresh consent, which connecting again after a revoke gives.
      revoked = false;
      return Response.json({
        access_token: accessToken(),
        refresh_token: currentRefreshToken(),
        id_token: `${base64url({ alg: "RS256" })}.${base64url(identity)}.signature`,
        expires_in: expiresIn,
        scope: granted.join(" "),
        token_type: "Bearer",
      });
    }
    if (url.origin + url.pathname === "https://www.googleapis.com/calendar/v3/users/me/calendarList") {
      calendarListRequests.push(url);
      if (!authorized(init)) return new Response("unauthorized", { status: 401 });
      const minAccessRole = url.searchParams.get("minAccessRole");
      return Response.json({
        items: calendars.filter((calendar) => !minAccessRole || calendar.accessRole === minAccessRole),
      });
    }
    const eventsPath = url.origin === "https://www.googleapis.com" ? EVENTS_PATH.exec(url.pathname) : null;
    if (eventsPath) {
      const method = init?.method ?? "GET";
      const calendarId = decodeURIComponent(eventsPath[1]!);
      const body = init?.body ? (JSON.parse(String(init.body)) as GoogleEvent) : undefined;
      const eventId = eventsPath[2] === undefined ? (body?.id ?? "") : decodeURIComponent(eventsPath[2]);
      const failure = failures.shift();
      if (failure === "unreachable") {
        eventRequests.push({ method, calendarId, eventId, status: 0, token: bearerOf(init) });
        throw new TypeError("fetch failed");
      }
      if (failure === "lost") {
        const carriedOut = authorized(init) ? eventsResponse(method, calendarId, eventId, body) : undefined;
        eventRequests.push({ method, calendarId, eventId, status: carriedOut?.status ?? 401, token: bearerOf(init) });
        throw new TypeError("fetch failed");
      }
      const res =
        failure !== undefined
          ? Response.json({ error: { code: failure } }, { status: failure })
          : !authorized(init)
            ? new Response("unauthorized", { status: 401 })
            : eventsResponse(method, calendarId, eventId, body);
      eventRequests.push({ method, calendarId, eventId, status: res.status, token: bearerOf(init) });
      return res;
    }
    return new Response("not found", { status: 404 });
  });

  return {
    /** Who signs in on Google's next consent screen. */
    connectsAs(account: { sub: string; email: string; name: string }) {
      identity = { ...account, email_verified: true };
    },
    /** What the user ticks on Google's next consent screen. */
    willGrant(scopes: readonly string[]) {
      granted = [...signInScopes, ...scopes];
    },
    hasCalendars(list: GoogleCalendar[]) {
      calendars = list;
    },
    /** Tokens issued from now on expire at once, so each use refreshes first. */
    expireTokensAtOnce() {
      expiresIn = 1;
    },
    /** The user revokes Adulting's access at Google: its tokens are refused until they connect again. */
    revoke() {
      revoked = true;
    },
    /** The next events requests fail, one each: with these statuses, unreachable, or with their answers lost. */
    failNextEventRequests(...next: Failure[]) {
      failures.push(...next);
    },
    /** The event `eventId` on `calendarId` as Google has it, cancelled once deleted; undefined if never added. */
    event(calendarId: string, eventId: string) {
      return events.get(`${calendarId}/${eventId}`);
    },
    /** Every event Google has, cancelled ones included. */
    events: () => [...events.values()],
    eventRequests,
    calendarListRequests,
    refreshes: () => refreshes,
  };
}

/** Settings' "Connect Google Calendar": asks Google for the calendar scopes, as the web app does. */
export function startCalendarConnect(app: App, session: string, scopes: readonly string[] = GOOGLE_CALENDAR_SCOPES) {
  return post(
    app,
    "/api/auth/link-social",
    { provider: "google", scopes, callbackURL: "/settings?calendar=connected", errorCallbackURL: "/settings" },
    { cookie: session },
  );
}

/** Runs the whole connect: start, consent at Google, and come back to the callback. */
export async function connectCalendar(app: App, session: string) {
  const start = await startCalendarConnect(app, session);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.request(`/api/auth/callback/google?code=fake-code&state=${state}`, {
    headers: { cookie: `${session}; ${cookiesFrom(start)}` },
  });
}
