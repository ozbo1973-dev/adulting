import { createTestDb } from "@adulting/database/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { effectivePreferences } from "./effective-preferences";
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

  /** Signs up and verifies a user, returning their session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
  }

  return { app, db, signUp };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

function get(app: App, path: string, cookie: string) {
  return app.request(path, { headers: { cookie } });
}

function patch(app: App, path: string, body: unknown, cookie: string) {
  return app.request(path, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify(body),
  });
}

describe("/api/v1/preferences", () => {
  it("has nothing set for a new user", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await get(app, "/api/v1/preferences", avery);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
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

  it("saves a user's due-soon window", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await patch(app, "/api/v1/preferences", { dueSoonDays: 14, dueSoonMiles: 250 }, avery);

    expect(res.status).toBe(200);
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({
      dueSoonDays: 14,
      dueSoonMiles: 250,
    });
  });

  it.each([{ dueSoonDays: 0 }, { dueSoonDays: 1.5 }, { dueSoonMiles: 0 }, { dueSoonMiles: null }])(
    "refuses a due-soon window of %o",
    async (window) => {
      const { app, signUp } = await setup();
      const avery = await signUp("Avery", "avery@example.com");

      const res = await patch(app, "/api/v1/preferences", window, avery);

      expect(res.status).toBe(400);
      expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({
        dueSoonDays: null,
        dueSoonMiles: null,
      });
    },
  );

  it("saves a user's time zone for them alone", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");

    const res = await patch(app, "/api/v1/preferences", { timeZone: "America/Denver" }, avery);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ timeZone: "America/Denver" });
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({ timeZone: "America/Denver" });
    expect(await (await get(app, "/api/v1/preferences", blake)).json()).toMatchObject({ timeZone: null });
  });

  it("can't be pointed at another user's preferences", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const { id: blakeId } = (await (await get(app, "/api/v1/me", blake)).json()) as { id: string };

    const res = await patch(app, "/api/v1/preferences", { userId: blakeId, timeZone: "Asia/Tokyo" }, avery);

    expect(res.status).toBe(400);
    expect(await (await get(app, "/api/v1/preferences", blake)).json()).toMatchObject({ timeZone: null });
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({ timeZone: null });
  });

  it("rejects a time zone that doesn't exist", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await patch(app, "/api/v1/preferences", { timeZone: "Mars/Olympus_Mons" }, avery);

    expect(res.status).toBe(400);
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({ timeZone: null });
  });

  it("can't clear a time zone once set", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    await patch(app, "/api/v1/preferences", { timeZone: "Europe/London" }, avery);

    const res = await patch(app, "/api/v1/preferences", { timeZone: null }, avery);

    expect(res.status).toBe(400);
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toMatchObject({ timeZone: "Europe/London" });
  });

  it("stores a time zone under its canonical name", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await patch(app, "/api/v1/preferences", { timeZone: "america/new_york" }, avery);

    expect(await res.json()).toMatchObject({ timeZone: "America/New_York" });
  });

  it("leaves preferences that aren't sent unchanged", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    await patch(app, "/api/v1/preferences", { timeZone: "Europe/London" }, avery);

    const res = await patch(app, "/api/v1/preferences", {}, avery);

    expect(await res.json()).toMatchObject({ timeZone: "Europe/London" });
  });

  it("remembers that the user dismissed the prompt to add a Baseline, alongside their time zone", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    await patch(app, "/api/v1/preferences", { timeZone: "Europe/London" }, avery);

    const res = await patch(app, "/api/v1/preferences", { baselinePromptDismissed: true }, avery);

    expect(res.status).toBe(200);
    expect(await (await get(app, "/api/v1/preferences", avery)).json()).toEqual({
      timeZone: "Europe/London",
      baselinePromptDismissed: true,
      dueSoonDays: null,
      dueSoonMiles: null,
      appointmentReminderMinutes: null,
      appointmentReminderEmails: null,
      reminderSendTime: null,
      maintenanceReminderEmails: null,
      dueDateReminderEmails: null,
    });
    expect((await patch(app, "/api/v1/preferences", { baselinePromptDismissed: "yes" }, avery)).status).toBe(400);
  });

  it("is only for signed-in users", async () => {
    const { app } = await setup();

    expect((await app.request("/api/v1/preferences")).status).toBe(401);
    expect((await patch(app, "/api/v1/preferences", { timeZone: "UTC" }, "")).status).toBe(401);
  });
});

describe("effective preferences", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("works out today in the user's saved time zone, and in UTC until they save one", async () => {
    const { app, db, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const { id: averyId } = (await (await get(app, "/api/v1/me", avery)).json()) as { id: string };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-01T03:00:00Z"));

    expect(await effectivePreferences(db, averyId)).toMatchObject({ timeZone: "UTC", today: "2026-11-01" });

    vi.useRealTimers();
    await patch(app, "/api/v1/preferences", { timeZone: "America/Denver" }, avery);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-01T03:00:00Z"));

    expect(await effectivePreferences(db, averyId)).toMatchObject({ timeZone: "America/Denver", today: "2026-10-31" });
  });
});

describe("/api/v1/me", () => {
  it("renames the signed-in user", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");

    const res = await patch(app, "/api/v1/me", { name: "  Avery Quinn " }, avery);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Avery Quinn", email: "avery@example.com" });
    expect(await (await get(app, "/api/v1/me", avery)).json()).toMatchObject({ name: "Avery Quinn" });
    expect(await (await get(app, "/api/v1/me", blake)).json()).toMatchObject({ name: "Blake" });
  });

  it("rejects a blank name and changes to anything else", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    expect((await patch(app, "/api/v1/me", { name: "   " }, avery)).status).toBe(400);
    expect((await patch(app, "/api/v1/me", { name: "Avery", email: "x@example.com" }, avery)).status).toBe(400);
    expect(await (await get(app, "/api/v1/me", avery)).json()).toMatchObject({ name: "Avery", email: "avery@example.com" });
  });
});
