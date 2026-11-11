import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { householdOf } from "./households";
import { requireSession, type SessionEnv } from "./middleware/require-session";
import { sweepReminders } from "./reminders";
import { seed } from "./seed";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

async function setup() {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail: async (email) => {
      outbox.push(email);
    },
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail });

  /** Signs up and verifies a user, returning their id and session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, cookie: cookiesFrom(res) };
  }

  return { app, auth, db, signUp };
}

function patchPreferences(app: Awaited<ReturnType<typeof setup>>["app"], body: unknown, cookie: string) {
  return app.request("/api/v1/preferences", {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify(body),
  });
}

/** Avery and Blake, with Blake put in Avery's Household as a Partner. */
async function sharedHousehold() {
  const context = await setup();
  const avery = await context.signUp("Avery", "avery@example.com");
  const blake = await context.signUp("Blake", "blake@example.com");
  const household = await householdOf(context.db, avery.id);
  await context.db
    .update(schema.householdMember)
    .set({ householdId: household!.id, role: "partner" })
    .where(eq(schema.householdMember.userId, blake.id));
  const preferencesOf = async (cookie: string) =>
    (await context.app.request("/api/v1/preferences", { headers: { cookie } })).json();
  return { ...context, avery, blake, preferencesOf };
}

describe("a Household", () => {
  it("is created when a user signs up by email, with them as its Owner", async () => {
    const { db, signUp } = await setup();

    const avery = await signUp("Avery", "avery@example.com");

    expect(await householdOf(db, avery.id)).toEqual({ id: expect.any(String), role: "owner" });
  });

  it("is each user's own", async () => {
    const { db, signUp } = await setup();

    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");

    expect((await householdOf(db, avery.id))?.id).not.toBe((await householdOf(db, blake.id))?.id);
  });

  it("is on every request of a signed-in user", async () => {
    const { auth, db, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const route = new Hono<SessionEnv>()
      .use(requireSession(() => auth, () => db))
      .get("/", (c) => c.json(c.get("household")));

    const res = await route.request("/", { headers: { cookie: avery.cookie } });

    expect(await res.json()).toEqual(await householdOf(db, avery.id));
  });

  it("is made for a signed-in user who somehow has none, so they aren't locked out", async () => {
    const { auth, db, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    await db.delete(schema.householdMember).where(eq(schema.householdMember.userId, avery.id));
    const route = new Hono<SessionEnv>()
      .use(requireSession(() => auth, () => db))
      .get("/", (c) => c.json(c.get("household")));

    const res = await route.request("/", { headers: { cookie: avery.cookie } });

    expect(await res.json()).toEqual({ id: expect.any(String), role: "owner" });
  });

  it("isn't left behind when the seed resets the demo user", async () => {
    const { db } = await setup();

    await seed({ db, secret: testSecret, today: new Date(2026, 9, 16) });
    await seed({ db, secret: testSecret, today: new Date(2026, 9, 16) });

    expect(await db.select().from(schema.household)).toHaveLength(1);
  });
});

describe("a Household's settings", () => {
  it("are read and saved for everyone in the Household: the due-soon window and Baseline-dismissed", async () => {
    const { app, avery, blake, preferencesOf } = await sharedHousehold();

    await patchPreferences(app, { dueSoonDays: 14, dueSoonMiles: 250, baselinePromptDismissed: true }, avery.cookie);

    expect(await preferencesOf(blake.cookie)).toMatchObject({
      dueSoonDays: 14,
      dueSoonMiles: 250,
      baselinePromptDismissed: true,
    });
  });

  it("leave the other preferences each person's own", async () => {
    const { app, avery, blake, preferencesOf } = await sharedHousehold();

    await patchPreferences(
      app,
      {
        timeZone: "Europe/London",
        reminderSendTime: "07:30",
        appointmentReminderMinutes: [30],
        appointmentReminderEmails: false,
        maintenanceReminderEmails: false,
        dueDateReminderEmails: false,
      },
      avery.cookie,
    );

    expect(await preferencesOf(avery.cookie)).toMatchObject({ timeZone: "Europe/London", reminderSendTime: "07:30" });
    expect(await preferencesOf(blake.cookie)).toEqual({
      timeZone: null,
      baselinePromptDismissed: null,
      dueSoonDays: null,
      dueSoonMiles: null,
      appointmentReminderMinutes: null,
      appointmentReminderEmails: null,
      reminderSendTime: null,
      maintenanceReminderEmails: null,
      dueDateReminderEmails: null,
    });
  });
});

describe("a Household's Vehicles and Appointments", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function send(app: Awaited<ReturnType<typeof setup>>["app"], method: string, path: string, cookie: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  it("are seen and changed by everyone in the Household", async () => {
    const { app, avery, blake } = await sharedHousehold();
    const vehicle = (await (await send(app, "POST", "/api/v1/vehicles", avery.cookie, { name: "Civic" })).json()) as { id: string };
    const item = (await (
      await send(app, "POST", "/api/v1/maintenance-items", blake.cookie, { vehicleId: vehicle.id, name: "Oil change", intervalMonths: 6 })
    ).json()) as { id: string };
    const appointment = (await (
      await send(app, "POST", "/api/v1/appointments", avery.cookie, {
        title: "Oil change",
        date: "2099-10-28",
        time: "09:30",
        maintenanceItemId: item.id,
      })
    ).json()) as { id: string };

    const seen = await send(app, "GET", `/api/v1/appointments/${appointment.id}`, blake.cookie);
    expect(seen.status).toBe(200);
    expect(await seen.json()).toMatchObject({ vehicle: { id: vehicle.id }, maintenanceItem: { id: item.id } });
    const renamed = await send(app, "PATCH", `/api/v1/vehicles/${vehicle.id}`, blake.cookie, { name: "Blue Civic" });
    expect(renamed.status).toBe(200);
    expect(await (await send(app, "GET", `/api/v1/vehicles/${vehicle.id}`, avery.cookie)).json()).toMatchObject({ name: "Blue Civic" });
  });

  it("send their Reminders by the Household's due-soon window, as the Owner changes it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
    const { app, db, avery } = await sharedHousehold();
    const mailer = { appUrl: origin, sendEmail: async () => "sent" as const };
    /** Avery's Reminders after a sweep at \`instant\`, signing in again as the session has expired by then. */
    async function remindersSweptAt(instant: string) {
      vi.setSystemTime(new Date(instant));
      await sweepReminders(db, mailer);
      const signedIn = await post(app, "/api/auth/sign-in/email", { email: "avery@example.com", password: "correct horse battery" });
      return (await send(app, "GET", "/api/v1/reminders", cookiesFrom(signedIn))).json();
    }
    const vehicle = (await (await send(app, "POST", "/api/v1/vehicles", avery.cookie, { name: "Civic" })).json()) as { id: string };
    await send(app, "POST", "/api/v1/maintenance-items", avery.cookie, {
      vehicleId: vehicle.id,
      name: "Registration renewal",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-12-30",
    });

    await patchPreferences(app, { dueSoonDays: 3 }, avery.cookie);

    expect(await remindersSweptAt("2026-12-01T12:00:00Z")).toEqual([]);
    expect(await remindersSweptAt("2026-12-28T12:00:00Z")).toMatchObject([{ dueStatus: "due_soon" }]);
  });
});
