import { OUTLOOK_CALENDAR_SCOPES } from "@adulting/validation";
import { vi } from "vitest";
import type { createApp } from "./app";
import { MICROSOFT_PERSONAL_TENANT } from "./auth";
import { cookiesFrom, post } from "./test-helpers";

// Microsoft, faked at `fetch` for the API's tests: its OAuth token endpoint and the parts of Microsoft Graph Adulting uses.

type App = ReturnType<typeof createApp>;

const GRAPH = "https://graph.microsoft.com";

/** What Microsoft grants at sign-in. Like Microsoft, it names Graph's scopes in full in its token responses. */
const signInScopes = ["openid", "profile", "email", "offline_access", `${GRAPH}/User.Read`];

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Claims the id token carries: a personal account by default. */
export type MicrosoftIdentity = { oid: string; tid: string; email?: string; preferred_username?: string; name?: string };

export type OutlookCalendar = {
  id: string;
  name: string;
  isDefaultCalendar?: boolean;
  canEdit: boolean;
  owner: { name: string; address: string };
};

type DateTimeTimeZone = { dateTime: string; timeZone: string };

/** An event as Graph keeps it; a deleted one is gone, its id answering 404. */
export type OutlookEvent = {
  id: string;
  calendarId: string;
  transactionId?: string;
  subject?: string;
  body?: { contentType: string; content: string };
  location?: { displayName: string };
  start?: DateTimeTimeZone;
  end?: DateTimeTimeZone;
};

/** A Graph events request the fake answered. */
export type GraphEventRequest = { method: string; path: string; status: number };

type Failure = number | "unreachable" | "lost";

const CALENDAR_EVENTS_PATH = /^\/v1\.0\/me\/calendars\/([^/]+)\/events$/;
const EVENT_PATH = /^\/v1\.0\/me\/events\/([^/]+)$/;

/**
 * Stands in for Microsoft: its token endpoint grants sign-in's scopes plus whatever the next consent is given, as
 * whoever signs in next; every refresh rotates the refresh token (refusing a stale one). Its Graph lists `calendars`
 * a page at a time and keeps events on them, a POST repeating a live event's `transactionId` answering with that event.
 */
export function fakeMicrosoft() {
  let identity: MicrosoftIdentity = { oid: "microsoft-456", tid: MICROSOFT_PERSONAL_TENANT, email: "avery@outlook.com", name: "Avery" };
  let granted = signInScopes;
  let refreshes = 0;
  let calendars: OutlookCalendar[] = [];
  let pageSize = 2;
  let expiresIn = 3600;
  let revoked = false;
  let nextId = 0;
  const failures: Failure[] = [];
  const events = new Map<string, OutlookEvent>();
  const eventRequests: GraphEventRequest[] = [];
  const currentRefreshToken = () => `microsoft-refresh-token-${refreshes}`;
  const authorized = (init?: RequestInit) =>
    !revoked && new Headers(init?.headers).get("authorization") === `Bearer microsoft-access-token-${refreshes}`;

  function eventsResponse(method: string, path: string, body: Omit<OutlookEvent, "id" | "calendarId"> | undefined) {
    const calendarEvents = CALENDAR_EVENTS_PATH.exec(path);
    if (calendarEvents && method === "POST") {
      const calendarId = decodeURIComponent(calendarEvents[1]!);
      if (!calendars.some((calendar) => calendar.id === calendarId)) {
        return Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 });
      }
      const repeated = [...events.values()].find(
        (event) => event.calendarId === calendarId && body?.transactionId !== undefined && event.transactionId === body.transactionId,
      );
      if (repeated) return Response.json(repeated, { status: 201 });
      // Graph's ids are long base64 strings, which can hold "/" and "=".
      const id = `AAMkAD${(nextId += 1)}/Rk=`;
      events.set(id, { ...body, id, calendarId });
      return Response.json(events.get(id), { status: 201 });
    }
    const eventPath = EVENT_PATH.exec(path);
    const stored = eventPath ? events.get(decodeURIComponent(eventPath[1]!)) : undefined;
    if (!eventPath || (method !== "PATCH" && method !== "DELETE")) return new Response("method not allowed", { status: 405 });
    if (!stored) return Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 });
    if (method === "PATCH") {
      events.set(stored.id, { ...stored, ...body, id: stored.id, calendarId: stored.calendarId });
      return Response.json(events.get(stored.id));
    }
    events.delete(stored.id);
    return new Response(null, { status: 204 });
  }

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.href === "https://login.microsoftonline.com/common/oauth2/v2.0/token") {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        if (revoked || body.get("refresh_token") !== currentRefreshToken()) {
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }
        refreshes += 1;
        // Better Auth asks for sign-in's scopes only; Microsoft's token still carries every one consented to.
        return Response.json({
          access_token: `microsoft-access-token-${refreshes}`,
          refresh_token: currentRefreshToken(),
          expires_in: expiresIn,
          scope: granted.join(" "),
          token_type: "Bearer",
        });
      }
      revoked = false;
      return Response.json({
        access_token: `microsoft-access-token-${refreshes}`,
        refresh_token: currentRefreshToken(),
        id_token: `${base64url({ alg: "RS256" })}.${base64url(identity)}.signature`,
        expires_in: expiresIn,
        scope: granted.join(" "),
        token_type: "Bearer",
      });
    }
    if (url.origin === GRAPH && url.pathname === "/v1.0/me/calendars") {
      if (!authorized(init)) return Response.json({ error: { code: "InvalidAuthenticationToken" } }, { status: 401 });
      const skip = Number(url.searchParams.get("$skip") ?? 0);
      const next = new URL(url);
      next.searchParams.set("$skip", String(skip + pageSize));
      return Response.json({
        value: calendars.slice(skip, skip + pageSize),
        ...(skip + pageSize < calendars.length && { "@odata.nextLink": next.href }),
      });
    }
    if (url.origin === GRAPH && (CALENDAR_EVENTS_PATH.test(url.pathname) || EVENT_PATH.test(url.pathname))) {
      const method = init?.method ?? "GET";
      const path = url.pathname;
      const body = init?.body ? (JSON.parse(String(init.body)) as Omit<OutlookEvent, "id" | "calendarId">) : undefined;
      const failure = failures.shift();
      if (failure === "unreachable") {
        eventRequests.push({ method, path, status: 0 });
        throw new TypeError("fetch failed");
      }
      if (failure === "lost") {
        const carriedOut = authorized(init) ? eventsResponse(method, path, body) : undefined;
        eventRequests.push({ method, path, status: carriedOut?.status ?? 401 });
        throw new TypeError("fetch failed");
      }
      const res =
        failure !== undefined
          ? Response.json({ error: { code: "ErrorInternalServerError" } }, { status: failure })
          : !authorized(init)
            ? Response.json({ error: { code: "InvalidAuthenticationToken" } }, { status: 401 })
            : eventsResponse(method, path, body);
      eventRequests.push({ method, path, status: res.status });
      return res;
    }
    return new Response("not found", { status: 404 });
  });

  return {
    /** Who signs in at Microsoft next, e.g. a work or school account's tenant. */
    willSignInAs(next: Partial<MicrosoftIdentity>) {
      identity = { ...identity, ...next };
    },
    /** What the user consents to on Microsoft's next consent screen, beyond sign-in's, named as Graph names them. */
    willGrant(scopes: readonly string[]) {
      granted = [...signInScopes, ...scopes.filter((scope) => scope !== "offline_access").map((scope) => `${GRAPH}/${scope}`)];
    },
    /** The calendars Graph lists, `perPage` to a page. */
    hasCalendars(list: OutlookCalendar[], perPage = 2) {
      calendars = list;
      pageSize = perPage;
    },
    /** Tokens issued from now on expire at once, so each use refreshes first. */
    expireTokensAtOnce() {
      expiresIn = 1;
    },
    /** The user removes Adulting's access at Microsoft: its tokens are refused until they connect again. */
    revoke() {
      revoked = true;
    },
    /** The next events requests fail, one each: with these statuses, unreachable, or with their answers lost. */
    failNextEventRequests(...next: Failure[]) {
      failures.push(...next);
    },
    /** The user deletes the event `id` in Outlook itself. */
    deleteInOutlook(id: string) {
      events.delete(id);
    },
    /** Every event Graph has; deleted ones are gone. */
    events: () => [...events.values()],
    eventRequests,
    refreshes: () => refreshes,
  };
}

/** Settings' "Connect Outlook calendar": asks Microsoft for the calendar scopes, as the web app does. */
export function startOutlookConnect(app: App, session: string, scopes: readonly string[] = OUTLOOK_CALENDAR_SCOPES) {
  return post(
    app,
    "/api/auth/link-social",
    { provider: "microsoft", scopes, callbackURL: "/settings?calendar=connected", errorCallbackURL: "/settings" },
    { cookie: session },
  );
}

/** Runs the whole connect: start, consent at Microsoft, and come back to the callback. */
export async function connectOutlook(app: App, session: string) {
  const start = await startOutlookConnect(app, session);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.request(`/api/auth/callback/microsoft?code=fake-code&state=${state}`, {
    headers: { cookie: `${session}; ${cookiesFrom(start)}` },
  });
}
