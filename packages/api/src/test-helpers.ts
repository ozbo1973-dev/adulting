import { createHash } from "node:crypto";
import { createTestDb } from "@adulting/database/testing";
import { createApp, type AppDeps } from "./app";
import { createAuth, type AuthConfig, type PasswordHashing } from "./auth";
import type { Email } from "./email";

export const origin = "http://localhost:3000";

export const testSecret = "test-secret-that-is-at-least-32-characters";

type App = ReturnType<typeof createApp>;

/** Household email for a test that sends none: it drops what it's given. */
export const unsentAppMail = () => ({ sendEmail: async () => undefined, appUrl: origin });

export function post(app: App, path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...headers },
    body: JSON.stringify(body),
  });
}

/** The first link in the latest email, as a same-origin path. */
export function linkIn(email: Email | undefined) {
  const url = email?.text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error("no link in email");
  const { pathname, search } = new URL(url);
  return pathname + search;
}

/** `name=value` pairs from Set-Cookie, ready to send back as a Cookie header. Expired cookies are left out. */
export function cookiesFrom(res: Response) {
  return res.headers
    .getSetCookie()
    .filter((cookie) => !/;\s*max-age=0\b/i.test(cookie))
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

const testPassword = "correct horse battery";

const sha256 = (password: string) => `sha256:${createHash("sha256").update(password).digest("hex")}`;

/** Password hashing that takes microseconds, not scrypt's ~100ms; a wrong password is still refused. */
export const quickPasswordHashing: PasswordHashing = {
  hash: async (password) => sha256(password),
  verify: async ({ hash, password }) => hash === sha256(password),
};

/** A signed-in person: who they are, and the cookie that carries their session. */
export type SignedIn = { id: string; email: string; cookie: string };

/**
 * A fresh database, auth and app for one test, wired with test defaults.
 * `overrides` are merged over those defaults, so a test passes exactly the dependency it needs.
 * Nobody is signed up: each test brings its own people.
 */
export async function testApp(overrides: { app?: Partial<AppDeps>; auth?: Partial<AuthConfig> } = {}) {
  const db = await createTestDb();
  /** Every email sent, by auth and by Household invites alike. */
  const outbox: Email[] = [];
  /** While `failing`, sending an email throws, as when Resend is down. */
  const mail = { failing: false };
  const sendEmail = async (email: Email) => {
    if (mail.failing) throw new Error("Resend is down");
    outbox.push(email);
  };
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail,
    passwordHashing: quickPasswordHashing,
    ...overrides.auth,
  });
  const app = createApp({
    getDb: () => db,
    getAuth: () => auth,
    getAppMailer: () => ({ sendEmail, appUrl: origin }),
    ...overrides.app,
  });

  async function signIn(email: string): Promise<SignedIn> {
    const res = await post(app, "/api/auth/sign-in/email", { email, password: testPassword });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, email, cookie: cookiesFrom(res) };
  }

  /** Signs up and verifies a person, then signs them in. */
  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password: testPassword });
    await app.request(linkIn(outbox.at(-1)));
    return signIn(email);
  }

  const request = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const get = async <T>(path: string, cookie: string) => (await (await request("GET", path, cookie)).json()) as T;

  /** Invites `person` into `owner`'s Household, and they accept, confirming. */
  async function joinHousehold(owner: { cookie: string }, person: { cookie: string; email: string }) {
    const invited = await request("POST", "/api/v1/household/invites", owner.cookie, { email: person.email });
    if (invited.status !== 201) throw new Error(`invite failed: ${invited.status} ${await invited.text()}`);
    const token = linkIn(outbox.at(-1)).split("/invite/")[1]!;
    const accepted = await request("POST", "/api/v1/household/invites/accept", person.cookie, { token, confirmed: true });
    if (accepted.status !== 200) throw new Error(`accept failed: ${accepted.status} ${await accepted.text()}`);
  }

  return { app, auth, db, outbox, mail, signUp, signIn, request, get, joinHousehold };
}
