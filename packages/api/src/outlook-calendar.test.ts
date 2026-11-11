import { createTestDb } from "@adulting/database/testing";
import { OUTLOOK_CALENDAR_SCOPES } from "@adulting/validation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { CalendarConnections } from "./calendar-connections";
import type { SignInMethods } from "./connected-accounts";
import type { Email } from "./email";
import { connectOutlook, fakeMicrosoft, startOutlookConnect } from "./fake-microsoft";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup({ outlookCalendarEnabled = true } = {}) {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail: async (email) => {
      outbox.push(email);
    },
    socialProviders: { microsoft: { clientId: "microsoft-client", clientSecret: "microsoft-secret" } },
    outlookCalendarEnabled,
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isOutlookCalendarEnabled: () => outlookCalendarEnabled });
  return { app, db, auth, outbox, microsoft: fakeMicrosoft() };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

async function signUpWithPassword(app: App, outbox: Email[]) {
  const password = "correct horse battery";
  await post(app, "/api/auth/sign-up/email", { name: "Avery", email: "avery@example.com", password });
  await app.request(linkIn(outbox.at(-1)));
  return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: "avery@example.com", password }));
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

const avery = { name: "Avery", address: "avery@outlook.com" };
const calendar = { id: "AAMkADcal1/Q=", name: "Calendar", isDefaultCalendar: true, canEdit: true, owner: avery };
const family = { id: "AAMkADcal2+x=", name: "Family", canEdit: true, owner: avery };
const shared = { id: "AAMkADcal3", name: "Sam's calendar", canEdit: true, owner: { name: "Sam", address: "sam@outlook.com" } };
const birthdays = { id: "AAMkADcal4", name: "Birthdays", canEdit: false, owner: avery };

describe("Outlook calendar switched off", () => {
  it("hides the calendars endpoints", async () => {
    const { app, outbox } = await setup({ outlookCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    expect((await calendars(app, session)).status).toBe(404);
    expect((await setDefault(app, session, { accountId: "x", calendarId: "y" })).status).toBe(404);
  });

  it("refuses to ask Microsoft for calendar scopes", async () => {
    const { app, outbox } = await setup({ outlookCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    const res = await startOutlookConnect(app, session);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "OUTLOOK_CALENDAR_DISABLED" });
  });

  it("still connects Microsoft for sign-in", async () => {
    const { app, outbox } = await setup({ outlookCalendarEnabled: false });
    const session = await signUpWithPassword(app, outbox);

    const res = await post(app, "/api/auth/link-social", { provider: "microsoft", callbackURL: "/settings" }, { cookie: session });

    expect(res.status).toBe(200);
  });
});

describe("connecting an Outlook calendar", () => {
  it("asks Microsoft for the calendar scopes with offline access, letting the user pick the account", async () => {
    const { app, outbox } = await setup();
    const session = await signUpWithPassword(app, outbox);

    const { url } = (await (await startOutlookConnect(app, session)).json()) as { url: string };

    const params = new URL(url).searchParams;
    expect(params.get("scope")?.split(" ")).toEqual(expect.arrayContaining([...OUTLOOK_CALENDAR_SCOPES]));
    expect(params.get("prompt")).toBe("select_account");
  });

  it("refuses scopes other than the calendar ones", async () => {
    const { app, outbox } = await setup();
    const session = await signUpWithPassword(app, outbox);

    const res = await startOutlookConnect(app, session, ["Mail.Read"]);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "SCOPES_NOT_ALLOWED" });
  });

  it("labels the account with its calendar use once calendar access is granted", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.hasCalendars([calendar]);

    await connectOutlook(app, session);

    const { connectedAccounts: accounts } = await connectedAccounts(app, session);
    expect(accounts).toMatchObject([{ provider: "microsoft", email: "avery@outlook.com", uses: ["sign-in", "calendar"] }]);
    expect((await calendarConnections(app, session)).accounts).toMatchObject([
      { provider: "microsoft", email: "avery@outlook.com", missingScopes: [], calendars: [{ id: calendar.id }] },
    ]);
  });

  it("doesn't count a Microsoft sign-in without calendar access as a calendar connection", async () => {
    const { app, outbox } = await setup();
    const session = await signUpWithPassword(app, outbox);
    // Microsoft grants offline access at every sign-in; it's calendar access that marks a calendar connection.
    const start = await post(app, "/api/auth/link-social", { provider: "microsoft", callbackURL: "/settings" }, { cookie: session });
    const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
    await app.request(`/api/auth/callback/microsoft?code=fake-code&state=${state}`, {
      headers: { cookie: `${session}; ${cookiesFrom(start)}` },
    });

    expect((await connectedAccounts(app, session)).connectedAccounts).toMatchObject([{ uses: ["sign-in"] }]);
    expect((await calendarConnections(app, session)).accounts).toEqual([]);
  });

  it("doesn't label the calendar use while switched off, even when granted", async () => {
    const { app, db, auth, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    await connectOutlook(app, session);

    const switchedOff = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isOutlookCalendarEnabled: () => false });

    expect((await connectedAccounts(switchedOff, session)).connectedAccounts).toMatchObject([{ uses: ["sign-in"] }]);
  });

  it("refuses a work or school account, connecting nothing", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.willSignInAs({ tid: "contoso-tenant", email: "avery@contoso.com" });

    const callback = await connectOutlook(app, session);

    expect(new URL(callback.headers.get("location")!, origin).searchParams.get("error")).toBe("work_school_microsoft_account");
    expect((await connectedAccounts(app, session)).connectedAccounts).toEqual([]);
  });
});

describe("owned Outlook calendars", () => {
  it("lists, across pages, only the calendars the user owns and can edit, the default one first", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.hasCalendars([shared, family, birthdays, calendar], 1);
    await connectOutlook(app, session);

    const [account] = (await calendarConnections(app, session)).accounts;

    expect(account?.calendars).toEqual([
      { id: calendar.id, name: "Calendar", primary: true },
      { id: family.id, name: "Family", primary: false },
    ]);
  });

  it("knows the user's calendars by their default calendar's owner, when they signed up to Microsoft with another email", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willSignInAs({ email: "avery@gmail.com" });
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    const owner = { name: "Avery", address: "outlook_5F3A@outlook.com" };
    microsoft.hasCalendars([{ ...calendar, owner }, { ...family, owner }, shared]);
    await connectOutlook(app, session);

    const [account] = (await calendarConnections(app, session)).accounts;

    expect(account?.calendars?.map(({ name }) => name)).toEqual(["Calendar", "Family"]);
  });

  it("saves a default calendar the user owns, and refuses one they don't", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.hasCalendars([calendar, family, shared]);
    await connectOutlook(app, session);
    const { accountId } = (await calendarConnections(app, session)).accounts[0]!;

    expect((await setDefault(app, session, { accountId, calendarId: shared.id })).status).toBe(400);
    expect((await setDefault(app, session, { accountId, calendarId: family.id })).status).toBe(200);

    expect((await calendarConnections(app, session)).defaultCalendar).toEqual({ accountId, calendarId: family.id });
  });

  it("saves each rotated refresh token, so every later refresh still works", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.hasCalendars([calendar]);
    microsoft.expireTokensAtOnce();
    await connectOutlook(app, session);

    await calendarConnections(app, session);
    const [account] = (await calendarConnections(app, session)).accounts;

    expect(microsoft.refreshes()).toBe(2);
    expect(account?.calendars).toHaveLength(1);
  });

  it("asks to reconnect when Microsoft refuses the stored tokens", async () => {
    const { app, outbox, microsoft } = await setup();
    const session = await signUpWithPassword(app, outbox);
    microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
    microsoft.hasCalendars([calendar]);
    await connectOutlook(app, session);

    microsoft.revoke();

    expect((await calendarConnections(app, session)).accounts).toMatchObject([{ missingScopes: [], calendars: null }]);
  });
});
