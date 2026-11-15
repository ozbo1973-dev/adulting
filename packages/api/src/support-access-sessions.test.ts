import { afterEach, describe, expect, it, vi } from "vitest";
import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { cookiesFrom, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

const HOUR = 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

/** Starts a Support Access session as `userId`, as the admin area's "Use Adulting as them" does. */
function startViewing(t: TestApp, administratorCookie: string, userId: string) {
  return t.request("POST", `/api/v1/admin/users/${userId}/support-access-session`, administratorCookie, {});
}

/** `cookie` without Better Auth's "don't remember me" cookie, as a browser that dropped it sends. */
function withoutDontRememberCookie(cookie: string) {
  return cookie
    .split("; ")
    .filter((pair) => !pair.includes("dont_remember"))
    .join("; ");
}

/** A user who has switched their Support Access on, and an Administrator viewing Adulting as them. */
async function viewingAsAvery(t: TestApp) {
  const avery = await t.signUp("Avery", "avery@example.com");
  await t.request("POST", "/api/v1/support-access", avery.cookie, {});
  const administrator = await signInAsAdministrator(t);
  const started = await startViewing(t, administrator.cookie, avery.id);
  expect(started.status).toBe(200);
  return { avery, administrator, viewing: cookiesFrom(started) };
}

describe("an Administrator using Support Access", () => {
  it("uses Adulting as a user whose Support Access is on, seeing what they see", async () => {
    const t = await testApp();
    const { viewing } = await viewingAsAvery(t);

    const me = await t.request("GET", "/api/v1/me", viewing);

    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ name: "Avery", email: "avery@example.com" });
  });

  it("is refused when the user's Support Access is off, and no session starts", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const administrator = await signInAsAdministrator(t);

    const refused = await startViewing(t, administrator.cookie, avery.id);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: "support_access_off" });
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect((await t.request("GET", "/api/v1/admin", administrator.cookie)).status).toBe(200);
  });

  it("is refused once the user's Support Access has been switched off", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    await t.request("DELETE", "/api/v1/support-access", avery.cookie);
    const administrator = await signInAsAdministrator(t);

    expect((await startViewing(t, administrator.cookie, avery.id)).status).toBe(409);
  });

  it("can't be used as someone who isn't a user", async () => {
    const t = await testApp();
    const administrator = await signInAsAdministrator(t);

    expect((await startViewing(t, administrator.cookie, administrator.id)).status).toBe(404);
    expect((await startViewing(t, administrator.cookie, "nobody")).status).toBe(404);
  });

  it("is for Administrators only", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const blake = await t.signUp("Blake", "blake@example.com");
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    expect((await startViewing(t, blake.cookie, avery.id)).status).toBe(403);
  });

  it("can't be started with the admin plugin's own endpoint", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const administrator = await signInAsAdministrator(t);

    const res = await t.request("POST", "/api/auth/admin/impersonate-user", administrator.cookie, { userId: avery.id });

    expect(res.status).toBe(404);
  });

  it("ends with End, returning the Administrator to their own session", async () => {
    const t = await testApp();
    const { viewing } = await viewingAsAvery(t);

    const ended = await t.request("DELETE", "/api/v1/support-access-session", viewing);

    expect(ended.status).toBe(200);
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    const administrator = cookiesFrom(ended);
    expect(await (await t.request("GET", "/api/v1/admin", administrator)).json()).toMatchObject({ email: "ada@adulting.example" });
  });

  it("has no End for a user's own session", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");

    expect((await t.request("DELETE", "/api/v1/support-access-session", avery.cookie)).status).toBe(404);
    expect((await t.request("GET", "/api/v1/me", avery.cookie)).status).toBe(200);
  });

  it("ends when the user switches their Support Access off", async () => {
    const t = await testApp();
    const { avery, viewing } = await viewingAsAvery(t);

    await t.request("DELETE", "/api/v1/support-access", avery.cookie);

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect((await t.request("GET", "/api/v1/me", avery.cookie)).status).toBe(200);
  });

  it("ends when the user's Support Access expires", async () => {
    const t = await testApp();
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(switchedOn);
    const { avery, viewing } = await viewingAsAvery(t);

    vi.setSystemTime(new Date(switchedOn.getTime() + 24 * HOUR - 1000));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(200);
    vi.setSystemTime(new Date(switchedOn.getTime() + 24 * HOUR));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect((await t.request("GET", "/api/v1/me", avery.cookie)).status).toBe(200);
  });

  it("records starting and ending in the Action log", async () => {
    const t = await testApp();
    const { avery, administrator, viewing } = await viewingAsAvery(t);
    await t.request("DELETE", "/api/v1/support-access-session", viewing);
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    const again = cookiesFrom(await startViewing(t, administrator.cookie, avery.id));
    await t.request("DELETE", "/api/v1/support-access", avery.cookie);

    const { actions } = await t.get<{ actions: { administratorEmail: string; action: string; subject: string }[] }>(
      "/api/v1/admin/actions",
      administrator.cookie,
    );

    expect((await t.request("GET", "/api/v1/me", again)).status).toBe(401);
    expect(actions.map(({ administratorEmail, action, subject }) => ({ administratorEmail, action, subject }))).toEqual([
      { administratorEmail: "ada@adulting.example", action: "ended_support_access", subject: "avery@example.com" },
      { administratorEmail: "ada@adulting.example", action: "started_support_access", subject: "avery@example.com" },
      { administratorEmail: "ada@adulting.example", action: "ended_support_access", subject: "avery@example.com" },
      { administratorEmail: "ada@adulting.example", action: "started_support_access", subject: "avery@example.com" },
    ]);
  });

  it("stays ended once the user's Support Access has expired, even if they switch it on again", async () => {
    const t = await testApp();
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(switchedOn);
    const { avery, viewing: jar } = await viewingAsAvery(t);
    // Only the browser's "don't remember me" cookie holds back Better Auth's 7-day session refresh, and the browser
    // can drop it: the session's end mustn't depend on it.
    const viewing = withoutDontRememberCookie(jar);

    vi.setSystemTime(new Date(switchedOn.getTime() + HOUR));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(200);
    vi.setSystemTime(new Date(switchedOn.getTime() + 25 * HOUR));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
  });

  it("goes on for the new 24 hours when the user switches Support Access on again while it's in use", async () => {
    const t = await testApp();
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(switchedOn);
    const { avery, viewing } = await viewingAsAvery(t);

    vi.setSystemTime(new Date(switchedOn.getTime() + 20 * HOUR));
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    vi.setSystemTime(new Date(switchedOn.getTime() + 30 * HOUR));

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(200);
  });

  it("records its ending once when it's found expired", async () => {
    const t = await testApp();
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(switchedOn);
    const { administrator, viewing } = await viewingAsAvery(t);

    vi.setSystemTime(new Date(switchedOn.getTime() + 25 * HOUR));
    await t.request("GET", "/api/v1/me", viewing);
    await t.request("GET", "/api/v1/me", viewing);

    expect(await actionsIn(t, administrator.cookie)).toEqual(["ended_support_access", "started_support_access"]);
  });

  it("records its ending once when it's found after the user switched Support Access off elsewhere", async () => {
    const t = await testApp();
    const { avery, administrator, viewing } = await viewingAsAvery(t);
    await t.db.update(schema.user).set({ supportAccessEndsAt: null }).where(eq(schema.user.id, avery.id));

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect(await actionsIn(t, administrator.cookie)).toEqual(["ended_support_access", "started_support_access"]);
  });

  it("ends, and is recorded once, when the Administrator signs out inside it", async () => {
    const t = await testApp();
    const { administrator, viewing } = await viewingAsAvery(t);

    expect((await t.request("POST", "/api/auth/sign-out", viewing, {})).status).toBe(200);
    await t.request("POST", "/api/auth/sign-out", viewing, {});

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect(await actionsIn(t, administrator.cookie)).toEqual(["ended_support_access", "started_support_access"]);
  });

  it("hands the Administrator back their own session once it has expired", async () => {
    const t = await testApp();
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(switchedOn);
    const { viewing } = await viewingAsAvery(t);
    vi.setSystemTime(new Date(switchedOn.getTime() + 25 * HOUR));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);

    const back = await t.request("GET", RETURN_PATH, viewing);

    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe("/admin");
    const administrator = mergeCookies(viewing, cookiesFrom(back));
    expect(await (await t.request("GET", "/api/v1/admin", administrator)).json()).toMatchObject({ email: "ada@adulting.example" });
  });

  it("sends someone without a waiting Administrator session to sign in", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");

    const back = await t.request("GET", RETURN_PATH, avery.cookie);

    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe("/sign-in");
  });

  it("ends a session still in use when the Administrator goes back to their own", async () => {
    const t = await testApp();
    const { administrator, viewing } = await viewingAsAvery(t);

    const back = await t.request("GET", RETURN_PATH, viewing);

    expect(back.headers.get("location")).toBe("/admin");
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
    expect(await actionsIn(t, administrator.cookie)).toEqual(["ended_support_access", "started_support_access"]);
  });
});

/** Where a browser whose Support Access session is over goes to get back to the admin area. */
const RETURN_PATH = "/api/auth/support-access/return";

/** `jar` with the cookies `set` sets replacing those of the same name. */
function mergeCookies(jar: string, set: string) {
  const cookies = new Map([...jar.split("; "), ...set.split("; ")].filter(Boolean).map((pair) => [pair.split("=")[0], pair] as const));
  return [...cookies.values()].join("; ");
}

/** The Action log's kinds, newest first. */
async function actionsIn(t: TestApp, administratorCookie: string) {
  const { actions } = await t.get<{ actions: { action: string }[] }>("/api/v1/admin/actions", administratorCookie);
  return actions.map(({ action }) => action);
}
