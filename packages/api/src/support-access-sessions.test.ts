import { afterEach, describe, expect, it, vi } from "vitest";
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
});
