import { createTestDb } from "@adulting/database/testing";
import { GOOGLE_CALENDAR_SCOPES } from "@adulting/validation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import type { Appointment } from "./appointments";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { connectCalendar, fakeGoogle } from "./fake-google";
import type { CalendarConnections } from "./calendar-connections";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

const personal = { id: "avery@gmail.com", summary: "Avery", accessRole: "owner", primary: true };
const work = { id: "work@group.calendar.google.com", summary: "Work", accessRole: "owner" };

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A user in Denver with their Google Calendar connected, owning `personal` and `work`. */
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
    socialProviders: { google: { clientId: "google-client", clientSecret: "google-secret" } },
    googleCalendarEnabled: true,
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isGoogleCalendarEnabled: () => true });
  const google = fakeGoogle();

  const password = "correct horse battery";
  await post(app, "/api/auth/sign-up/email", { name: "Avery", email: "avery@example.com", password });
  await app.request(linkIn(outbox.at(-1)));
  const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: "avery@example.com", password }));
  await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
  google.willGrant(GOOGLE_CALENDAR_SCOPES);
  google.hasCalendars([personal, work]);
  await connectCalendar(app, cookie);
  const connections = (await (await send(app, "GET", "/api/v1/calendars", cookie)).json()) as CalendarConnections;
  const accountId = connections.accounts[0]!.accountId;

  return { app, db, auth, google, cookie, accountId };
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

describe("adding an Appointment to Google Calendar", () => {
  it("creates an event on the chosen calendar, at its time, and shows it added", async () => {
    const { app, google, cookie, accountId } = await connected();

    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    expect(appointment.calendar).toEqual({ accountId, calendarId: work.id, status: "added", owner: { name: "Avery", isCaller: true } });
    expect(google.events()).toEqual([
      expect.objectContaining({
        status: "confirmed",
        summary: "Oil change",
        location: "Main St Auto",
        description: "Bring the coupon",
        // 09:30 in Denver, an hour long.
        start: { dateTime: "2026-10-28T15:30:00.000Z", timeZone: "America/Denver" },
        end: { dateTime: "2026-10-28T16:30:00.000Z", timeZone: "America/Denver" },
      }),
    ]);
    expect(google.eventRequests).toMatchObject([{ method: "POST", calendarId: work.id }]);
  });
});

async function patch(app: App, cookie: string, id: string, body: Record<string, unknown>) {
  const res = await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, body);
  expect(res.status).toBe(200);
  return (await res.json()) as Appointment;
}

describe("keeping the event in step with its Appointment", () => {
  it("updates the same event when the Appointment is edited", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation", time: "11:00" });

    expect(edited.calendar).toMatchObject({ status: "added" });
    expect(google.events()).toEqual([
      expect.objectContaining({
        status: "confirmed",
        summary: "Tyre rotation",
        start: { dateTime: "2026-10-28T17:00:00.000Z", timeZone: "America/Denver" },
      }),
    ]);
    expect(google.eventRequests.map(({ method }) => method)).toEqual(["POST", "PUT"]);
  });

  it("moves the event to another calendar, deleting it from the first", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const moved = await patch(app, cookie, appointment.id, { calendar: { accountId, calendarId: personal.id } });

    expect(moved.calendar).toEqual({ accountId, calendarId: personal.id, status: "added", owner: { name: "Avery", isCaller: true } });
    const [workEvent, personalEvent] = google.events();
    expect(workEvent).toMatchObject({ status: "cancelled" });
    expect(personalEvent).toMatchObject({ status: "confirmed", summary: "Oil change" });
  });

  it("deletes the event when the Appointment is taken off its calendar", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const takenOff = await patch(app, cookie, appointment.id, { calendar: null });

    expect(takenOff.calendar).toBeNull();
    expect(google.events()).toMatchObject([{ status: "cancelled" }]);
  });

  it("leaves the event as it is when the Appointment is marked done", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    await patch(app, cookie, appointment.id, { done: true });

    expect(google.eventRequests.map(({ method }) => method)).toEqual(["POST"]);
  });
});

describe("cancelling and deleting", () => {
  it("deletes the event when the Appointment is cancelled, and adds it back when it's restored", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const cancelled = await patch(app, cookie, appointment.id, { cancelled: true });
    const cancelledEvents = google.events();
    const restored = await patch(app, cookie, appointment.id, { cancelled: false });

    expect(cancelled.calendar).toEqual({ accountId, calendarId: work.id, status: "removed", owner: { name: "Avery", isCaller: true } });
    expect(cancelledEvents).toMatchObject([{ status: "cancelled" }]);
    expect(restored.calendar).toEqual({ accountId, calendarId: work.id, status: "added", owner: { name: "Avery", isCaller: true } });
    expect(google.events()).toMatchObject([{ status: "confirmed", summary: "Oil change" }]);
  });

  it("deletes the event when the Appointment is deleted", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const res = await send(app, "DELETE", `/api/v1/appointments/${appointment.id}`, cookie);

    expect(res.status).toBe(204);
    expect(google.events()).toMatchObject([{ status: "cancelled" }]);
  });

  it("retries a deleted Appointment's failed event delete on the next change", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    google.failNextEventRequests(503);
    await send(app, "DELETE", `/api/v1/appointments/${appointment.id}`, cookie);
    const afterFailure = google.events();

    await addAppointment(app, cookie, { ...oilChange, title: "Inspection" });

    expect(afterFailure).toMatchObject([{ status: "confirmed" }]);
    expect(google.events()).toMatchObject([{ status: "cancelled" }]);
  });
});

describe("retries", () => {
  it("shows a write Google failed as failed, and retries it", async () => {
    const { app, google, cookie, accountId } = await connected();
    google.failNextEventRequests("unreachable");
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const res = await send(app, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie);

    expect(appointment.calendar).toMatchObject({ status: "failed" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Appointment).calendar).toMatchObject({ status: "added" });
    expect(google.events()).toHaveLength(1);
  });

  it("counts Google's 409 as added when a retry finds the event a lost answer added", async () => {
    const { app, google, cookie, accountId } = await connected();
    google.failNextEventRequests("lost");
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const retried = (await (await send(app, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie)).json()) as Appointment;

    expect(appointment.calendar).toMatchObject({ status: "failed" });
    expect(retried.calendar).toMatchObject({ status: "added" });
    expect(google.eventRequests).toMatchObject([
      { method: "POST", status: 200 },
      { method: "POST", status: 409 },
      { method: "PUT", status: 200 },
    ]);
    // One event, with the one id every write used.
    expect(google.events()).toHaveLength(1);
    expect(new Set(google.eventRequests.map(({ eventId }) => eventId)).size).toBe(1);
  });

  it("uses a valid Google event id, the same for the Appointment on any calendar", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    await patch(app, cookie, appointment.id, { calendar: { accountId, calendarId: personal.id } });

    const ids = new Set(google.events().map(({ id }) => id));

    expect(ids.size).toBe(1);
    // Google's rule for client-supplied ids: base32hex characters, 5 to 1024 of them.
    expect([...ids][0]).toMatch(/^[a-v0-9]{5,1024}$/);
  });
});

describe("a revoked or expired connection", () => {
  it("asks to reconnect when Google refuses the tokens, then catches the event up on retry", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    google.revoke();

    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation" });
    await connectCalendar(app, cookie);
    const retried = (await (await send(app, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie)).json()) as Appointment;

    expect(edited.title).toBe("Tyre rotation");
    expect(edited.calendar).toMatchObject({ status: "reconnect" });
    expect(retried.calendar).toMatchObject({ status: "added" });
    expect(google.events()).toMatchObject([{ status: "confirmed", summary: "Tyre rotation" }]);
  });

  it("asks to reconnect when an expired token can't be refreshed", async () => {
    const { app, google, cookie, accountId } = await connected();
    google.expireTokensAtOnce();
    await connectCalendar(app, cookie);
    google.revoke();

    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    expect(appointment.calendar).toMatchObject({ status: "reconnect" });
    expect(google.eventRequests).toEqual([]);
  });

  it("keeps the .ics download while a reconnect is needed", async () => {
    const { app, google, cookie, accountId } = await connected();
    google.revoke();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const res = await send(app, "GET", `/api/v1/appointments/${appointment.id}/ics`, cookie);

    expect(res.status).toBe(200);
    expect(await res.text()).toContain("SUMMARY:Oil change");
  });
});

describe("disconnecting the calendar's account", () => {
  it("leaves the event in place and the Appointment on no calendar", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });

    const unlinked = await post(app, "/api/auth/unlink-account", { accountId }, { cookie });
    const edited = await patch(app, cookie, appointment.id, { title: "Tyre rotation" });

    expect(unlinked.status).toBe(200);
    expect(edited.calendar).toBeNull();
    expect(google.events()).toMatchObject([{ status: "confirmed", summary: "Oil change" }]);
  });
});

describe("choosing a calendar", () => {
  it("adds a new Appointment to no calendar unless one is chosen", async () => {
    const { app, google, cookie } = await connected();

    const appointment = await addAppointment(app, cookie, oilChange);

    expect(appointment.calendar).toBeNull();
    expect(google.eventRequests).toEqual([]);
  });

  it("refuses a calendar on an account that isn't the user's", async () => {
    const { app, cookie } = await connected();

    const res = await send(app, "POST", "/api/v1/appointments", cookie, {
      ...oilChange,
      calendar: { accountId: "someone-elses-account", calendarId: work.id },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "calendar_not_found" });
    expect((await (await send(app, "GET", "/api/v1/appointments", cookie)).json()) as Appointment[]).toEqual([]);
  });

  it("refuses a calendar, and offers no retry, while Google Calendar is switched off", async () => {
    const { db, auth, cookie, accountId } = await connected();
    const switchedOff = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isGoogleCalendarEnabled: () => false });

    const res = await send(switchedOff, "POST", "/api/v1/appointments", cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    const appointment = await addAppointment(switchedOff, cookie, { ...oilChange, calendar: null });
    const retry = await send(switchedOff, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie);

    expect(res.status).toBe(400);
    expect(appointment.calendar).toBeNull();
    expect(retry.status).toBe(404);
  });
});

describe("writes left waiting", () => {
  it("deletes a deleted Appointment's event once a needed reconnect is made", async () => {
    const { app, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    google.revoke();
    await send(app, "DELETE", `/api/v1/appointments/${appointment.id}`, cookie);
    const whileRevoked = google.events();

    await connectCalendar(app, cookie);
    await addAppointment(app, cookie, { ...oilChange, title: "Inspection" });

    expect(whileRevoked).toMatchObject([{ status: "confirmed" }]);
    expect(google.events()).toMatchObject([{ status: "cancelled" }]);
  });

  it("records a change made while Google Calendar is switched off, and carries it out on retry once it's on", async () => {
    const { app, db, auth, google, cookie, accountId } = await connected();
    const appointment = await addAppointment(app, cookie, { ...oilChange, calendar: { accountId, calendarId: work.id } });
    const switchedOff = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail, isGoogleCalendarEnabled: () => false });

    const cancelled = (await (await send(switchedOff, "PATCH", `/api/v1/appointments/${appointment.id}`, cookie, { cancelled: true })).json()) as Appointment;
    const retried = (await (await send(app, "POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie)).json()) as Appointment;

    expect(cancelled.calendar).toMatchObject({ status: "pending" });
    expect(retried.calendar).toMatchObject({ status: "removed" });
    expect(google.events()).toMatchObject([{ status: "cancelled" }]);
  });
});
