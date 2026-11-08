import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { householdOf } from "./households";
import { requireSession, type SessionEnv } from "./middleware/require-session";
import { seed } from "./seed";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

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
  const app = createApp({ getDb: () => db, getAuth: () => auth });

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
