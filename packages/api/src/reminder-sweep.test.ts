import { createHash, createHmac } from "node:crypto";
import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

const signingKeys = { currentSigningKey: "sig_current_test_key", nextSigningKey: "sig_next_test_key" };

const sweepUrl = `${origin}/api/v1/reminder-sweep`;

/** `keys` null is a deployment without QStash configured; `mailer` false, one without the reminder mailer. */
async function setup(keys: typeof signingKeys | null = signingKeys, { mailer = true } = {}) {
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
  const emailed: Email[] = [];
  const app = createApp({
    getDb: () => db,
    getAuth: () => auth,
    getInviteMail: unsentInviteMail,
    getQStashSigningKeys: () => keys ?? undefined,
    getReminderMailer: mailer
      ? () => ({
          appUrl: origin,
          sendEmail: async (email) => {
            emailed.push(email);
            return "sent" as const;
          },
        })
      : undefined,
  });

  /** Signs up a user in Denver with a dentist cleaning whose Reminder is due 2026-10-22 13:30 UTC; their cookie. */
  async function withAppointment() {
    const email = "avery@example.com";
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name: "Avery", email, password });
    await app.request(linkIn(outbox.at(-1)));
    const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
    const headers = { "content-type": "application/json", origin, cookie };
    await app.request("/api/v1/preferences", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ timeZone: "America/Denver" }),
    });
    await post(app, "/api/v1/appointments", { title: "Dentist cleaning", date: "2026-10-22", time: "09:30", reminderMinutes: [120] }, { cookie });
    return cookie;
  }

  return { app, withAppointment, emailed };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

/** A QStash request signature: an HS256 JWT over the URL and a hash of the body, as QStash signs each delivery. */
function signature(key: string, body: string, { url = sweepUrl, lifetimeSeconds = 300 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const claims = encode({
    iss: "Upstash",
    sub: url,
    iat: now,
    nbf: now,
    exp: now + lifetimeSeconds,
    jti: "jwt_test",
    body: createHash("sha256").update(body).digest("base64url"),
  });
  return `${header}.${claims}.${createHmac("sha256", key).update(`${header}.${claims}`).digest("base64url")}`;
}

function sweep(app: App, headers: Record<string, string> = {}, body = "") {
  return app.request(sweepUrl, { method: "POST", headers, body });
}

async function unreadCount(app: App, cookie: string) {
  return (await (await app.request("/api/v1/reminders/unread-count", { headers: { cookie } })).json()) as { count: number };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/v1/reminder-sweep", () => {
  it("sends the Reminders that are due, in the app and by email, when QStash signs the request", async () => {
    const { app, withAppointment, emailed } = await setup();
    const cookie = await withAppointment();
    vi.setSystemTime(new Date("2026-10-22T13:31:00Z"));

    const res = await sweep(app, { "upstash-signature": signature(signingKeys.currentSigningKey, "") });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 1, emailed: 1 });
    expect(await unreadCount(app, cookie)).toEqual({ count: 1 });
    expect(emailed).toMatchObject([{ to: "avery@example.com", subject: "Reminder: Dentist cleaning" }]);
  });

  it("takes a request signed with the next signing key, while QStash's keys rotate", async () => {
    const { app } = await setup();

    const res = await sweep(app, { "upstash-signature": signature(signingKeys.nextSigningKey, "{}") }, "{}");

    expect(res.status).toBe(200);
  });

  it.each([
    ["no signature", {}, ""],
    ["a signature by another key", { "upstash-signature": signature("sig_someone_else", "") }, ""],
    ["a signature over another body", { "upstash-signature": signature(signingKeys.currentSigningKey, "") }, "{}"],
    ["an expired signature", { "upstash-signature": signature(signingKeys.currentSigningKey, "", { lifetimeSeconds: -60 }) }, ""],
    ["a garbled signature", { "upstash-signature": "not-a-jwt" }, ""],
  ])("refuses a request with %s, sending nothing", async (_, headers, body) => {
    const { app, withAppointment } = await setup();
    const cookie = await withAppointment();
    vi.setSystemTime(new Date("2026-10-22T13:31:00Z"));

    const res = await sweep(app, headers, body);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "invalid_signature" });
    expect(await unreadCount(app, cookie)).toEqual({ count: 0 });
  });

  it.each([
    ["QStash's signing keys", () => setup(null)],
    ["the reminder mailer", () => setup(signingKeys, { mailer: false })],
  ])("answers 503 without %s configured, so nothing can trigger it", async (_, configured) => {
    const { app } = await configured();

    const res = await sweep(app, { "upstash-signature": signature(signingKeys.currentSigningKey, "") });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "sweep_not_configured" });
  });
});
