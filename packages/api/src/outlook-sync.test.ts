import { createTestDb } from "@adulting/database/testing";
import { OUTLOOK_CALENDAR_SCOPES } from "@adulting/validation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import type { Appointment } from "./appointments";
import { createAuth } from "./auth";
import type { CalendarConnections } from "./calendar-connections";
import type { Email } from "./email";
import { connectOutlook, fakeMicrosoft } from "./fake-microsoft";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

const avery = { name: "Avery", address: "avery@outlook.com" };
const calendar = { id: "AAMkADcal1/Q=", name: "Calendar", isDefaultCalendar: true, canEdit: true, owner: avery };
const family = { id: "AAMkADcal2+x=", name: "Family", canEdit: true, owner: avery };

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A user in Denver with their Outlook calendar connected, owning `calendar` and `family`. */
async function connected() {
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
    outlookCalendarEnabled: true,
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isOutlookCalendarEnabled: () => true });
  const microsoft = fakeMicrosoft();

  const password = "correct horse battery";
  await post(app, "/api/auth/sign-up/email", { name: "Avery", email: "avery@example.com", password });
  await app.request(linkIn(outbox.at(-1)));
  const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: "avery@example.com", password }));
  await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
  microsoft.willGrant(OUTLOOK_CALENDAR_SCOPES);
  microsoft.hasCalendars([calendar, family]);
  await connectOutlook(app, cookie);
  const connections = (await (await send(app, "GET", "/api/v1/calendars", cookie)).json()) as CalendarConnections;
  const accountId = connections.accounts[0]!.accountId;

  return { app, db, auth, microsoft, cookie, accountId };
}

type App = ReturnType<typeof createApp>;

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const oilChange = { title: "Oil change", date: "2026-10-28", time: "09:30", location: "Main St Auto", notes: "Bring the coupon" };

async function addAppointment(app: App, cookie: string, body: Record<string, unknown>) {
  const res = await send(app, "POST", "/api/v1/appointments", cookie, body);
  expect(res.status).toBe(201);
  return (await res.json()) as Appointment;
}

async function patch(app: App, cookie: string, id: string, body: Record<string, unknown>) {
  const res = await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, body);
  expect(res.status).toBe(200);
  return (await res.json()) as Appointment;
}

async function retry(app: App, cookie: string, id: string) {
  return (await (await send(app, "POST", `/api/v1/appointments/${id}/calendar/retry`, cookie)).json()) as Appointment;
}

const methods = (requests: { method: string }[]) => requests.map(({ method }) => method);

describe("adding an Appointment to an Outlook calendar", () => {
  it("creates an event on the chosen calendar, on the wall clock of its time zone, with a transactionId", async () => {
    const { app, microsoft, cookie, accountId } = await connected();

    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    expect(appointment.calendar).toEqual({ accountId, calendarId: family.id, status: "added", owner: { name: "Avery", isCaller: true } });
    expect(microsoft.events()).toEqual([
      expect.objectContaining({
        calendarId: family.id,
        transactionId: appointment.id.replaceAll("-", ""),
        subject: "Oil change",
        location: { displayName: "Main St Auto" },
        body: { contentType: "text", content: "Bring the coupon" },
        // 09:30 in Denver, an hour long.
        start: { dateTime: "2026-10-28T09:30:00", timeZone: "America/Denver" },
        end: { dateTime: "2026-10-28T10:30:00", timeZone: "America/Denver" },
      }),
    ]);
  });
});

describe("keeping the Outlook event in step with its Appointment", () => {
  it("updates the same event, by Graph's id, when the Appointment is edited", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation", time: "11:00" });

    expect(edited.calendar).toMatchObject({ status: "added" });
    expect(microsoft.events()).toEqual([
      expect.objectContaining({ subject: "Tyre rotation", start: { dateTime: "2026-10-28T11:00:00", timeZone: "America/Denver" } }),
    ]);
    expect(methods(microsoft.eventRequests)).toEqual(["POST", "PATCH"]);
  });

  it("moves the event to another calendar, deleting it from the first", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const moved = await patch(app, cookie, appointment.id, { calendar: { accountId, calendarId: calendar.id } });

    expect(moved.calendar).toEqual({ accountId, calendarId: calendar.id, status: "added", owner: { name: "Avery", isCaller: true } });
    expect(microsoft.events()).toMatchObject([{ calendarId: calendar.id, subject: "Oil change" }]);
  });

  it("adds the event again when it was deleted in Outlook", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });
    microsoft.deleteInOutlook(microsoft.events()[0]!.id);

    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation" });

    expect(edited.calendar).toMatchObject({ status: "added" });
    expect(microsoft.events()).toMatchObject([{ subject: "Tyre rotation" }]);
  });
});

describe("cancelling and deleting on Outlook", () => {
  it("deletes the event when the Appointment is cancelled, and adds it back when it's restored", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const cancelled = await patch(app, cookie, appointment.id, { cancelled: true });
    const cancelledEvents = microsoft.events();
    const restored = await patch(app, cookie, appointment.id, { cancelled: false });

    expect(cancelled.calendar).toEqual({ accountId, calendarId: family.id, status: "removed", owner: { name: "Avery", isCaller: true } });
    expect(cancelledEvents).toEqual([]);
    expect(restored.calendar).toEqual({ accountId, calendarId: family.id, status: "added", owner: { name: "Avery", isCaller: true } });
    expect(microsoft.events()).toMatchObject([{ subject: "Oil change" }]);
  });

  it("deletes the event when the Appointment is deleted", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const res = await send(app, "DELETE", `/api/v1/appointments/${appointment.id}`, cookie);

    expect(res.status).toBe(204);
    expect(microsoft.events()).toEqual([]);
  });
});

describe("Outlook retries", () => {
  it("shows a write Microsoft failed as failed, and retries it", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    microsoft.failNextEventRequests(503);
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const retried = await retry(app, cookie, appointment.id);

    expect(appointment.calendar).toMatchObject({ status: "failed" });
    expect(retried.calendar).toMatchObject({ status: "added" });
    expect(microsoft.events()).toHaveLength(1);
  });

  it("gets back the event a lost answer added, by its transactionId, rather than adding a second", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    microsoft.failNextEventRequests("lost");
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    const retried = await retry(app, cookie, appointment.id);
    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation" });

    expect(appointment.calendar).toMatchObject({ status: "failed" });
    expect(retried.calendar).toMatchObject({ status: "added" });
    expect(edited.calendar).toMatchObject({ status: "added" });
    expect(microsoft.events()).toMatchObject([{ subject: "Tyre rotation" }]);
    expect(methods(microsoft.eventRequests)).toEqual(["POST", "POST", "PATCH"]);
  });
});

describe("a revoked Outlook connection", () => {
  it("asks to reconnect when Microsoft refuses the tokens, then catches the event up on retry", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });
    microsoft.revoke();

    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation" });
    await connectOutlook(app, cookie);
    const retried = await retry(app, cookie, appointment.id);

    expect(edited.calendar).toMatchObject({ status: "reconnect" });
    expect(retried.calendar).toMatchObject({ status: "added" });
    expect(microsoft.events()).toMatchObject([{ subject: "Tyre rotation" }]);
  });

  it("asks to reconnect when an expired token can't be refreshed", async () => {
    const { app, microsoft, cookie, accountId } = await connected();
    microsoft.expireTokensAtOnce();
    await connectOutlook(app, cookie);
    microsoft.revoke();

    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    expect(appointment.calendar).toMatchObject({ status: "reconnect" });
    expect(microsoft.eventRequests).toEqual([]);
  });
});

describe("Outlook calendars switched off", () => {
  it("refuses an Outlook calendar, and offers no retry", async () => {
    const { db, auth, cookie, accountId } = await connected();
    const switchedOff = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isOutlookCalendarEnabled: () => false });

    const res = await send(switchedOff, "POST", "/api/v1/appointments", cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });
    const appointment = await addAppointment(switchedOff, cookie, { ...oilChange, calendar: null });
    const retryRes = await send(switchedOff, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie);

    expect(res.status).toBe(400);
    expect(retryRes.status).toBe(404);
  });

  it("refuses an Outlook calendar while only Google Calendar is switched on", async () => {
    const { db, auth, cookie, accountId } = await connected();
    const googleOnly = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isGoogleCalendarEnabled: () => true });

    const res = await send(googleOnly, "POST", "/api/v1/appointments", cookie, { ...oilChange, calendar: { accountId, calendarId: family.id } });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "calendar_not_found" });
  });
});
