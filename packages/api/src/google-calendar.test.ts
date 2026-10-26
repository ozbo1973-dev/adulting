import { createTestDb } from "@adulting/database/testing";
import { CALENDAR_SCOPES } from "@adulting/validation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { SignInMethods } from "./connected-accounts";
import type { Email } from "./email";
import type { CalendarConnections } from "./google-calendar";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

const [calendarListScope, eventsScope] = CALENDAR_SCOPES;
const signInScopes = ["openid", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/userinfo.profile"];

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

type GoogleCalendar = { id: string; summary: string; accessRole: string; primary?: boolean };

/**
 * Stands in for Google: its token endpoint grants whatever scopes the next consent is given, every
 * refresh rotates the refresh token (refusing a stale one), and its Calendar API lists `calendars`.
 */
function fakeGoogle() {
  let granted = signInScopes;
  let refreshes = 0;
  let calendars: GoogleCalendar[] = [];
  let expiresIn = 3600;
  const calendarListRequests: URL[] = [];
  const currentRefreshToken = () => `google-refresh-token-${refreshes}`;

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.href === "https://oauth2.googleapis.com/token") {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("grant_type") === "refresh_token") {
        if (body.get("refresh_token") !== currentRefreshToken()) return Response.json({ error: "invalid_grant" }, { status: 400 });
        refreshes += 1;
        return Response.json({
          access_token: `google-access-token-${refreshes}`,
          refresh_token: currentRefreshToken(),
          expires_in: expiresIn,
          scope: granted.join(" "),
          token_type: "Bearer",
        });
      }
      const identity = { sub: "google-123", email: "avery@gmail.com", email_verified: true, name: "Avery" };
      return Response.json({
        access_token: `google-access-token-${refreshes}`,
        refresh_token: currentRefreshToken(),
        id_token: `${base64url({ alg: "RS256" })}.${base64url(identity)}.signature`,
        expires_in: expiresIn,
        scope: granted.join(" "),
        token_type: "Bearer",
      });
    }
    if (url.origin + url.pathname === "https://www.googleapis.com/calendar/v3/users/me/calendarList") {
      calendarListRequests.push(url);
      const authorization = new Headers(init?.headers).get("authorization");
      if (authorization !== `Bearer google-access-token-${refreshes}`) return new Response("unauthorized", { status: 401 });
      const minAccessRole = url.searchParams.get("minAccessRole");
      return Response.json({
        items: calendars.filter((calendar) => !minAccessRole || calendar.accessRole === minAccessRole),
      });
    }
    return new Response("not found", { status: 404 });
  });

  return {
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
    calendarListRequests,
    refreshes: () => refreshes,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup({ googleCalendarEnabled = true } = {}) {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail: async (email) => {
      outbox.push(email);
    },
    socialProviders: { google: { clientId: "google-client", clientSecret: "google-secret" } },
    googleCalendarEnabled,
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, isGoogleCalendarEnabled: () => googleCalendarEnabled });
  return { app, db, auth, outbox, google: fakeGoogle() };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

async function signInWithGoogle(app: App) {
  const start = await post(app, "/api/auth/sign-in/social", { provider: "google", callbackURL: "/", errorCallbackURL: "/sign-in" });
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  const callback = await app.request(`/api/auth/callback/google?code=fake-code&state=${state}`, {
    headers: { cookie: cookiesFrom(start) },
  });
  return cookiesFrom(callback);
}

async function signUpWithPassword(app: App, outbox: Email[]) {
  const password = "correct horse battery";
  await post(app, "/api/auth/sign-up/email", { name: "Avery", email: "avery@example.com", password });
  await app.request(linkIn(outbox.at(-1)));
  return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: "avery@example.com", password }));
}

/** Settings' "Connect Google Calendar": asks Google for the calendar scopes, as the web app does. */
function startCalendarConnect(app: App, session: string, scopes: readonly string[] = CALENDAR_SCOPES) {
  return post(
    app,
    "/api/auth/link-social",
    { provider: "google", scopes, callbackURL: "/settings?calendar=connected", errorCallbackURL: "/settings" },
    { cookie: session },
  );
}

/** Runs the whole connect: start, consent at Google, and come back to the callback. */
async function connectCalendar(app: App, session: string) {
  const start = await startCalendarConnect(app, session);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.request(`/api/auth/callback/google?code=fake-code&state=${state}`, {
    headers: { cookie: `${session}; ${cookiesFrom(start)}` },
  });
}

async function connectedAccounts(app: App, session: string) {
  const res = await app.request("/api/v1/connected-accounts", { headers: { cookie: session } });
  return (await res.json()) as SignInMethods;
}

function calendars(app: App, session: string) {
  return app.request("/api/v1/calendars", { headers: { cookie: session } });
}

async function calendarConnections(app: App, session: string) {
  return (await (await calendars(app, session)).json()) as CalendarConnections;
}

function setDefault(app: App, session: string, body: unknown) {
  return app.request("/api/v1/calendars/default", {
    method: "PUT",
    headers: { "content-type": "application/json", origin, cookie: session },
    body: JSON.stringify(body),
  });
}

const work = { id: "work@group.calendar.google.com", summary: "Work", accessRole: "owner" };
const personal = { id: "avery@gmail.com", summary: "Avery", accessRole: "owner", primary: true };
const shared = { id: "team@group.calendar.google.com", summary: "Team", accessRole: "writer" };

describe("Google Calendar switched off", () => {
  it("hides the calendars endpoints", async () => {
    const { app, outbox } = await setup({ googleCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    expect((await calendars(app, session)).status).toBe(404);
    expect((await setDefault(app, session, { accountId: "x", calendarId: "y" })).status).toBe(404);
  });

  it("refuses to ask Google for calendar scopes", async () => {
    const { app, outbox } = await setup({ googleCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    const res = await startCalendarConnect(app, session);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "GOOGLE_CALENDAR_DISABLED" });
  });

  it("still connects Google for sign-in", async () => {
    const { app, outbox } = await setup({ googleCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    const res = await post(app, "/api/auth/link-social", { provider: "google", callbackURL: "/settings" }, { cookie: session });

    expect(res.status).toBe(200);
  });
});

describe("connecting Google Calendar", () => {
  it("asks Google for the calendar scopes with offline access and a fresh consent", async () => {
    const { app, outbox } = await setup();
    const session = await signUpWithPassword(app, outbox);

    const res = await startCalendarConnect(app, session);
    const url = new URL(((await res.json()) as { url: string }).url);

    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(expect.arrayContaining([...CALENDAR_SCOPES]));
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
  });

  it("refuses scopes other than the calendar ones, and other providers", async () => {
    const { app, outbox } = await setup();
    const session = await signUpWithPassword(app, outbox);

    const gmail = await startCalendarConnect(app, session, ["https://www.googleapis.com/auth/gmail.readonly"]);
    const microsoft = await post(
      app,
      "/api/auth/link-social",
      { provider: "microsoft", scopes: CALENDAR_SCOPES, callbackURL: "/settings" },
      { cookie: session },
    );

    expect(gmail.status).toBe(400);
    expect(await gmail.json()).toMatchObject({ code: "SCOPES_NOT_ALLOWED" });
    expect(microsoft.status).toBe(400);
  });

  it("labels the account with its calendar use once both scopes are granted", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);

    const callback = await connectCalendar(app, session);

    expect(callback.headers.get("location")).toBe("/settings?calendar=connected");
    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", email: "avery@gmail.com", uses: ["sign-in", "calendar"] }],
    });
    expect(await calendarConnections(app, session)).toMatchObject({
      accounts: [{ email: "avery@gmail.com", missingScopes: [] }],
    });
  });

  it("adds the calendar use to a Google account already used to sign in", async () => {
    const { app, google } = await setup();
    const session = await signInWithGoogle(app);
    google.willGrant(CALENDAR_SCOPES);

    await connectCalendar(app, session);

    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", uses: ["sign-in", "calendar"] }],
    });
  });

  it("detects a scope left unticked at consent, and lists no calendars for it", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant([calendarListScope!]);
    google.hasCalendars([personal]);

    await connectCalendar(app, session);

    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", uses: ["sign-in"] }],
    });
    expect(await calendarConnections(app, session)).toMatchObject({
      accounts: [{ missingScopes: [eventsScope], calendars: null }],
    });
    expect(google.calendarListRequests).toEqual([]);
  });

  it("doesn't count a Google sign-in without calendar scopes as a calendar connection", async () => {
    const { app } = await setup();
    const session = await signInWithGoogle(app);

    expect(await calendarConnections(app, session)).toEqual({ accounts: [], defaultCalendar: null });
  });

  it("doesn't label the calendar use while switched off, even when granted", async () => {
    const { app, db, auth, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    await connectCalendar(app, session);
    const switchedOff = createApp({ getDb: () => db, getAuth: () => auth, isGoogleCalendarEnabled: () => false });

    expect(await connectedAccounts(switchedOff, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", uses: ["sign-in"] }],
    });
  });
});

describe("owned calendars", () => {
  it("lists only calendars the user owns, the primary one first", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    google.hasCalendars([work, shared, personal]);
    await connectCalendar(app, session);

    const { accounts } = await calendarConnections(app, session);

    expect(accounts[0]?.calendars).toEqual([
      { id: "avery@gmail.com", name: "Avery", primary: true },
      { id: "work@group.calendar.google.com", name: "Work", primary: false },
    ]);
    expect(google.calendarListRequests[0]?.searchParams.get("minAccessRole")).toBe("owner");
  });

  it("saves a default calendar the user owns", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    google.hasCalendars([personal, work]);
    await connectCalendar(app, session);
    const { accounts } = await calendarConnections(app, session);
    const choice = { accountId: accounts[0]!.accountId, calendarId: work.id };

    const res = await setDefault(app, session, choice);

    expect(res.status).toBe(200);
    expect((await calendarConnections(app, session)).defaultCalendar).toEqual(choice);
  });

  it("refuses a default calendar the user doesn't own", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    google.hasCalendars([personal, shared]);
    await connectCalendar(app, session);
    const { accounts } = await calendarConnections(app, session);

    const notOwned = await setDefault(app, session, { accountId: accounts[0]!.accountId, calendarId: shared.id });
    const otherAccount = await setDefault(app, session, { accountId: "someone-elses-account", calendarId: personal.id });

    expect(notOwned.status).toBe(400);
    expect(await notOwned.json()).toEqual({ error: "calendar_not_owned" });
    expect(otherAccount.status).toBe(400);
    expect((await calendarConnections(app, session)).defaultCalendar).toBeNull();
  });

  it("saves each rotated refresh token, so every later refresh still works", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    google.hasCalendars([personal]);
    google.expireTokensAtOnce();
    await connectCalendar(app, session);

    const first = await calendarConnections(app, session);
    const second = await calendarConnections(app, session);

    expect(google.refreshes()).toBe(2);
    expect(first.accounts[0]?.calendars).toHaveLength(1);
    expect(second.accounts[0]?.calendars).toHaveLength(1);
  });

  it("asks to reconnect when Google refuses the stored tokens", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    await connectCalendar(app, session);
    // Revoked at Google: the stored access token is no longer accepted.
    vi.stubGlobal("fetch", async () => new Response("unauthorized", { status: 401 }));

    const { accounts } = await calendarConnections(app, session);

    expect(accounts).toMatchObject([{ missingScopes: [], calendars: null }]);
  });

  it("asks to reconnect, rather than failing, when Google can't be reached", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    await connectCalendar(app, session);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });

    const res = await calendars(app, session);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ accounts: [{ missingScopes: [], calendars: null }] });
  });
});

describe("disconnecting a calendar's Google account", () => {
  function unlink(app: App, session: string, accountId: string) {
    return post(app, "/api/auth/unlink-account", { accountId }, { cookie: session });
  }

  it("removes both its sign-in and calendar uses, and the default calendar on it", async () => {
    const { app, outbox, google } = await setup();
    const session = await signUpWithPassword(app, outbox);
    google.willGrant(CALENDAR_SCOPES);
    google.hasCalendars([personal]);
    await connectCalendar(app, session);
    const { accounts } = await calendarConnections(app, session);
    await setDefault(app, session, { accountId: accounts[0]!.accountId, calendarId: personal.id });

    const res = await unlink(app, session, accounts[0]!.accountId);

    expect(res.status).toBe(200);
    expect(await connectedAccounts(app, session)).toMatchObject({ connectedAccounts: [] });
    expect(await calendarConnections(app, session)).toEqual({ accounts: [], defaultCalendar: null });
  });

  it("is refused when it's the last sign-in method", async () => {
    const { app, google } = await setup();
    const session = await signInWithGoogle(app);
    google.willGrant(CALENDAR_SCOPES);
    await connectCalendar(app, session);
    const { accounts } = await calendarConnections(app, session);

    const res = await unlink(app, session, accounts[0]!.accountId);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "FAILED_TO_UNLINK_LAST_ACCOUNT" });
    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", uses: ["sign-in", "calendar"], removable: false }],
    });
  });
});
