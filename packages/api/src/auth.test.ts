import { createTestDb } from "@adulting/database/testing";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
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
  return { app, outbox };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

const credentials = { name: "Avery", email: "avery@example.com", password: "correct horse battery" };

async function signUpAndVerify(app: App, outbox: Email[]) {
  await post(app, "/api/auth/sign-up/email", credentials);
  await app.request(linkIn(outbox.at(-1)));
}

describe("/api/v1 session protection", () => {
  it("rejects requests without a session", async () => {
    const { app } = await setup();

    const res = await app.request("/api/v1/me");

    expect(res.status).toBe(401);
  });

  it("rejects every private route without a session, whatever its method", async () => {
    const { app } = await setup();
    // Only these answer before the session check: health for uptime checks, the sweep for QStash's signature.
    const isPublic = (path: string) => path === "/api/v1/health" || path === "/api/v1/reminder-sweep";
    const routes = app.routes.filter(
      ({ method, path }) => method !== "ALL" && path.startsWith("/api/v1/") && !isPublic(path),
    );

    // A floor, so a change to how routes are listed can't pass this by finding none.
    expect(routes.length).toBeGreaterThan(50);
    for (const { method, path } of routes) {
      const url = path.replace(/:\w+/g, "00000000-0000-4000-8000-000000000000");
      const res = await app.request(url, { method, headers: { "content-type": "application/json", origin }, body: method === "GET" ? undefined : "{}" });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("serves requests from a verified, signed-in user", async () => {
    const { app, outbox } = await setup();
    await signUpAndVerify(app, outbox);

    const signIn = await post(app, "/api/auth/sign-in/email", {
      email: credentials.email,
      password: credentials.password,
    });
    const res = await app.request("/api/v1/me", { headers: { cookie: cookiesFrom(signIn) } });

    expect(signIn.status).toBe(200);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Avery", email: "avery@example.com" });
  });
});

describe("email + password sign-up", () => {
  it("rejects passwords shorter than 12 characters", async () => {
    const { app } = await setup();

    const res = await post(app, "/api/auth/sign-up/email", { ...credentials, password: "elevenchars" });

    expect(res.status).toBe(400);
  });

  it("accepts a 12-character password with no composition rules", async () => {
    const { app } = await setup();

    const res = await post(app, "/api/auth/sign-up/email", { ...credentials, password: "aaaaaaaaaaaa" });

    expect(res.status).toBe(200);
  });

  it("does not sign in until the email is verified", async () => {
    const { app, outbox } = await setup();
    await post(app, "/api/auth/sign-up/email", credentials);

    const signIn = await post(app, "/api/auth/sign-in/email", {
      email: credentials.email,
      password: credentials.password,
    });

    expect(signIn.status).toBe(403);
    expect(cookiesFrom(signIn)).not.toContain("session_token");
    expect(outbox.map((email) => email.to)).toEqual([credentials.email, credentials.email]);
  });

  it("signs the user in when they follow the verification link", async () => {
    const { app, outbox } = await setup();
    await post(app, "/api/auth/sign-up/email", credentials);

    const verify = await app.request(linkIn(outbox.at(-1)));
    const res = await app.request("/api/v1/me", { headers: { cookie: cookiesFrom(verify) } });

    expect(res.status).toBe(200);
  });
});

describe("sign out", () => {
  it("ends the session", async () => {
    const { app, outbox } = await setup();
    await signUpAndVerify(app, outbox);
    const signIn = await post(app, "/api/auth/sign-in/email", {
      email: credentials.email,
      password: credentials.password,
    });
    const cookie = cookiesFrom(signIn);

    await post(app, "/api/auth/sign-out", {}, { cookie });
    const res = await app.request("/api/v1/me", { headers: { cookie } });

    expect(res.status).toBe(401);
  });
});

describe("password reset", () => {
  it("sets a new password from the emailed link", async () => {
    const { app, outbox } = await setup();
    await signUpAndVerify(app, outbox);

    await post(app, "/api/auth/request-password-reset", {
      email: credentials.email,
      redirectTo: "/reset-password",
    });
    const link = await app.request(linkIn(outbox.at(-1)));
    const token = new URL(link.headers.get("location")!, origin).searchParams.get("token");
    const reset = await post(app, "/api/auth/reset-password", { token, newPassword: "a brand new passphrase" });
    const oldPassword = await post(app, "/api/auth/sign-in/email", {
      email: credentials.email,
      password: credentials.password,
    });
    const newPassword = await post(app, "/api/auth/sign-in/email", {
      email: credentials.email,
      password: "a brand new passphrase",
    });

    expect(reset.status).toBe(200);
    expect(oldPassword.status).toBe(401);
    expect(newPassword.status).toBe(200);
  });
});

describe("auth emails", () => {
  it("are sent in the background without holding up the response", async () => {
    const db = await createTestDb();
    const background: Promise<unknown>[] = [];
    const auth = createAuth({
      db,
      baseURL: origin,
      secret: testSecret,
      sendEmail: () => new Promise(() => {}),
      runInBackground: (promise) => background.push(promise),
    });
    const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail });

    const res = await post(app, "/api/auth/sign-up/email", credentials);

    expect(res.status).toBe(200);
    expect(background.length).toBeGreaterThan(0);
  });
});

describe("a failed auth email", () => {
  it("is logged instead of rejecting the background task", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = await createTestDb();
    const background: Promise<unknown>[] = [];
    const auth = createAuth({
      db,
      baseURL: origin,
      secret: testSecret,
      sendEmail: () => Promise.reject(new Error("Resend is down")),
      runInBackground: (promise) => background.push(promise),
    });
    const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail });

    const res = await post(app, "/api/auth/sign-up/email", credentials);

    expect(res.status).toBe(200);
    await expect(Promise.all(background)).resolves.toBeDefined();
    expect(logged).toHaveBeenCalled();
  });
});

describe("rate limiting", () => {
  it("throttles repeated sign-in attempts from one address", async () => {
    const { app } = await setup();

    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await post(
        app,
        "/api/auth/sign-in/email",
        { email: credentials.email, password: "not the right password" },
        { "x-forwarded-for": "203.0.113.7" },
      );
      statuses.push(res.status);
    }

    expect(statuses.at(-1)).toBe(429);
  });
});
