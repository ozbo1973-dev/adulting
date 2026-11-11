import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { GOOGLE_CALENDAR_SCOPES } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import type { Appointment } from "./appointments";
import { createAuth } from "./auth";
import type { CalendarConnections } from "./calendar-connections";
import type { Email } from "./email";
import { connectCalendar, fakeGoogle } from "./fake-google";
import { householdOf } from "./households";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

const averysCalendar = { id: "avery@gmail.com", summary: "Avery", accessRole: "owner", primary: true };
const blakesCalendar = { id: "blake@gmail.com", summary: "Blake", accessRole: "owner", primary: true };
const oilChange = { title: "Oil change", date: "2099-10-28", time: "09:30" };

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Avery, the Owner, with Google Calendar connected, and Blake, a Partner in the same Household. */
async function household({ partnerConnected = false } = {}) {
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
  google.willGrant(GOOGLE_CALENDAR_SCOPES);
  const password = "correct horse battery";

  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, cookie: cookiesFrom(res) };
  }

  const request = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** Connects the person's Google Calendar, returning the account's id. */
  async function connect(cookie: string, calendar: typeof averysCalendar) {
    google.hasCalendars([calendar]);
    await connectCalendar(app, cookie);
    const connections = (await (await request("GET", "/api/v1/calendars", cookie)).json()) as CalendarConnections;
    return connections.accounts[0]!.accountId;
  }

  const avery = await signUp("Avery", "avery@example.com");
  const blake = await signUp("Blake", "blake@example.com");
  const householdId = (await householdOf(db, avery.id))!.id;
  await db
    .update(schema.householdMember)
    .set({ householdId, role: "partner", createdAt: new Date() })
    .where(eq(schema.householdMember.userId, blake.id));
  const averysAccount = await connect(avery.cookie, averysCalendar);
  let blakesAccount: string | undefined;
  if (partnerConnected) {
    google.connectsAs({ sub: "google-456", email: "blake@gmail.com", name: "Blake" });
    blakesAccount = await connect(blake.cookie, blakesCalendar);
  }

  async function add(cookie: string, body: Record<string, unknown>) {
    const res = await request("POST", "/api/v1/appointments", cookie, body);
    expect(res.status).toBe(201);
    return (await res.json()) as Appointment;
  }
  async function patch(cookie: string, id: string, body: Record<string, unknown>) {
    const res = await request("PATCH", `/api/v1/appointments/${id}`, cookie, body);
    expect(res.status).toBe(200);
    return (await res.json()) as Appointment;
  }
  const onAverysCalendar = () =>
    add(avery.cookie, { ...oilChange, calendar: { accountId: averysAccount, calendarId: averysCalendar.id } });

  return { db, google, avery, blake, averysAccount, blakesAccount: blakesAccount!, request, add, patch, onAverysCalendar };
}

describe("a Partner changing an Appointment on the Owner's calendar", () => {
  it("updates the Owner's Calendar Event, through the Owner's connection, with one provider call", async () => {
    const { google, blake, onAverysCalendar, patch } = await household();
    const appointment = await onAverysCalendar();

    const edited = await patch(blake.cookie, appointment.id, { title: "Tyre rotation" });

    expect(edited.calendar).toMatchObject({ calendarId: averysCalendar.id, status: "added" });
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed", summary: "Tyre rotation" })]);
    expect(google.eventRequests.map(({ method }) => method)).toEqual(["POST", "PUT"]);
    expect(google.eventRequests.at(-1)).toMatchObject({ calendarId: averysCalendar.id, token: "google-access-token-0" });
  });

  it("deletes the Owner's Calendar Event when the Partner cancels it, and brings it back when they restore it", async () => {
    const { google, blake, onAverysCalendar, patch } = await household();
    const appointment = await onAverysCalendar();

    const cancelled = await patch(blake.cookie, appointment.id, { cancelled: true });

    expect(cancelled.calendar).toMatchObject({ calendarId: averysCalendar.id, status: "removed" });
    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(google.eventRequests.at(-1)).toMatchObject({ method: "DELETE", token: "google-access-token-0" });
    expect(google.eventRequests).toHaveLength(2);

    const restored = await patch(blake.cookie, appointment.id, { cancelled: false });

    expect(restored.calendar).toMatchObject({ status: "added" });
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed" })]);
  });

  it("deletes the Owner's Calendar Event when the Partner deletes the Appointment", async () => {
    const { google, blake, request, onAverysCalendar } = await household();
    const appointment = await onAverysCalendar();

    const res = await request("DELETE", `/api/v1/appointments/${appointment.id}`, blake.cookie);

    expect(res.status).toBe(204);
    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(google.eventRequests.at(-1)).toMatchObject({ method: "DELETE", token: "google-access-token-0" });
    expect(google.eventRequests).toHaveLength(2);
  });

  it("makes no provider call for a save that leaves the Appointment on the Owner's calendar", async () => {
    const { google, blake, averysAccount, onAverysCalendar, patch } = await household();
    const appointment = await onAverysCalendar();

    const saved = await patch(blake.cookie, appointment.id, { calendar: { accountId: averysAccount, calendarId: averysCalendar.id } });

    expect(saved.calendar).toMatchObject({ calendarId: averysCalendar.id, status: "added" });
    expect(google.eventRequests).toHaveLength(1);
  });

  it("retries a delete the Owner's connection couldn't carry out, when the Partner next changes an Appointment", async () => {
    const { google, avery, blake, request, add, patch, onAverysCalendar } = await household();
    const appointment = await onAverysCalendar();
    const other = await add(blake.cookie, { ...oilChange, title: "Dentist" });
    google.failNextEventRequests(500);
    await request("DELETE", `/api/v1/appointments/${appointment.id}`, avery.cookie);
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed" })]);

    await patch(blake.cookie, other.id, { title: "Dentist, moved" });

    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
  });
});

describe("everyone in the Household seeing a Calendar Event", () => {
  it("shows its state and whose calendar it's on, to the Owner and the Partner alike", async () => {
    const { avery, blake, request, onAverysCalendar } = await household();
    const appointment = await onAverysCalendar();
    const seenBy = async (cookie: string) =>
      ((await (await request("GET", `/api/v1/appointments/${appointment.id}`, cookie)).json()) as Appointment).calendar;

    expect(await seenBy(blake.cookie)).toMatchObject({ status: "added", owner: { name: "Avery", isCaller: false } });
    expect(await seenBy(avery.cookie)).toMatchObject({ status: "added", owner: { name: "Avery", isCaller: true } });
  });

  it("lets the Owner and the Partner each retry a failed sync, through the Owner's connection", async () => {
    const { google, avery, blake, request, onAverysCalendar, patch } = await household();
    const appointment = await onAverysCalendar();
    const retry = async (cookie: string) => {
      const res = await request("POST", `/api/v1/appointments/${appointment.id}/calendar/retry`, cookie);
      expect(res.status).toBe(200);
      return (await res.json()) as Appointment;
    };

    google.failNextEventRequests(500);
    expect((await patch(blake.cookie, appointment.id, { title: "Tyre rotation" })).calendar).toMatchObject({ status: "failed" });
    expect((await retry(blake.cookie)).calendar).toMatchObject({ status: "added" });
    expect(google.eventRequests.at(-1)).toMatchObject({ method: "PUT", token: "google-access-token-0" });

    google.failNextEventRequests(500);
    expect((await patch(avery.cookie, appointment.id, { title: "Brakes" })).calendar).toMatchObject({ status: "failed" });
    expect((await retry(avery.cookie)).calendar).toMatchObject({ status: "added" });
    expect(google.events()).toEqual([expect.objectContaining({ summary: "Brakes" })]);
  });

  it("says a reconnect is the Owner's to do", async () => {
    const { google, avery, blake, request, onAverysCalendar, patch } = await household();
    const appointment = await onAverysCalendar();
    google.revoke();

    const edited = await patch(blake.cookie, appointment.id, { title: "Tyre rotation" });

    expect(edited.calendar).toMatchObject({ status: "reconnect", owner: { name: "Avery", isCaller: false } });
    const seen = (await (await request("GET", `/api/v1/appointments/${appointment.id}`, avery.cookie)).json()) as Appointment;
    expect(seen.calendar).toMatchObject({ status: "reconnect", owner: { name: "Avery", isCaller: true } });
  });

  it("lets the Partner download the .ics of an Appointment on the Owner's calendar", async () => {
    const { blake, request, onAverysCalendar } = await household();
    const appointment = await onAverysCalendar();

    const res = await request("GET", `/api/v1/appointments/${appointment.id}/ics`, blake.cookie);

    expect(res.status).toBe(200);
    expect(await res.text()).toContain("SUMMARY:Oil change");
  });
});

describe("adding an Appointment to a calendar", () => {
  it("puts it on the Partner's own calendar, through their connection, and it stays theirs whoever edits it", async () => {
    const { google, avery, blake, blakesAccount, add, patch } = await household({ partnerConnected: true });
    const appointment = await add(avery.cookie, oilChange);

    const added = await patch(blake.cookie, appointment.id, { calendar: { accountId: blakesAccount, calendarId: blakesCalendar.id } });

    expect(added.calendar).toMatchObject({ calendarId: blakesCalendar.id, status: "added", owner: { name: "Blake", isCaller: true } });
    expect(google.eventRequests).toMatchObject([{ method: "POST", calendarId: blakesCalendar.id, token: "google-456-access-token-0" }]);

    const edited = await patch(avery.cookie, appointment.id, { title: "Tyre rotation" });

    expect(edited.calendar).toMatchObject({ calendarId: blakesCalendar.id, owner: { name: "Blake", isCaller: false } });
    expect(google.eventRequests.at(-1)).toMatchObject({ method: "PUT", calendarId: blakesCalendar.id, token: "google-456-access-token-0" });
  });

  it("refuses the Partner adding it to a calendar on the Owner's account", async () => {
    const { avery, blake, averysAccount, request, add } = await household();
    const appointment = await add(avery.cookie, oilChange);

    const res = await request("PATCH", `/api/v1/appointments/${appointment.id}`, blake.cookie, {
      calendar: { accountId: averysAccount, calendarId: averysCalendar.id },
    });

    expect(res.status).toBe(400);
  });

  it.each([
    ["to another calendar", { accountId: "blake", calendarId: blakesCalendar.id }],
    ["off it", null],
  ])("refuses the Partner moving a Calendar Event on the Owner's calendar %s", async (_, calendar) => {
    const { google, blake, blakesAccount, request, onAverysCalendar } = await household({ partnerConnected: true });
    const appointment = await onAverysCalendar();

    const res = await request("PATCH", `/api/v1/appointments/${appointment.id}`, blake.cookie, {
      calendar: calendar && { ...calendar, accountId: blakesAccount },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "calendar_not_yours" });
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed" })]);
    expect(google.eventRequests).toHaveLength(1);
  });
});
