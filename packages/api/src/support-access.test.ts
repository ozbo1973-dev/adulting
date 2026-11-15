import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminUser } from "./admin-users";
import { createAdministrator } from "./administrators";
import { cookiesFrom, post, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type SupportAccess = { endsAt: string | null };

const HOUR = 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

/** Freezes the clock at `instant`; only Date, so the database's own timers keep running. */
function clockAt(instant: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
}

async function supportAccessOf(t: TestApp, cookie: string) {
  const res = await t.request("GET", "/api/v1/support-access", cookie);
  expect(res.status).toBe(200);
  return (await res.json()) as SupportAccess;
}

describe("Support Access", () => {
  it("is off until the user switches it on", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");

    expect(await supportAccessOf(t, avery.cookie)).toEqual({ endsAt: null });
  });

  it("switched on, lasts 24 hours, and says when it ends", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    clockAt(new Date("2026-11-15T09:30:00Z"));

    const res = await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ endsAt: "2026-11-16T09:30:00.000Z" });
    expect(await supportAccessOf(t, avery.cookie)).toEqual({ endsAt: "2026-11-16T09:30:00.000Z" });
  });

  it("can be switched off before it ends", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    const res = await t.request("DELETE", "/api/v1/support-access", avery.cookie);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ endsAt: null });
    expect(await supportAccessOf(t, avery.cookie)).toEqual({ endsAt: null });
  });

  it("is off once 24 hours have passed, without the user doing anything", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    clockAt(switchedOn);
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    vi.setSystemTime(new Date(switchedOn.getTime() + 24 * HOUR - 1));
    expect(await supportAccessOf(t, avery.cookie)).toEqual({ endsAt: "2026-11-16T09:30:00.000Z" });
    vi.setSystemTime(new Date(switchedOn.getTime() + 24 * HOUR));
    expect(await supportAccessOf(t, avery.cookie)).toEqual({ endsAt: null });
  });

  it("is each user's own: one switching it on leaves their Partner's off", async () => {
    const t = await testApp();
    const owner = await t.signUp("Avery", "avery@example.com");
    const partner = await t.signUp("Blake", "blake@example.com");
    await t.joinHousehold(owner, partner);

    await t.request("POST", "/api/v1/support-access", partner.cookie, {});

    expect(await supportAccessOf(t, owner.cookie)).toEqual({ endsAt: null });
    expect((await supportAccessOf(t, partner.cookie)).endsAt).not.toBeNull();
  });

  it("can't be read or switched without a session", async () => {
    const t = await testApp();

    expect((await t.request("GET", "/api/v1/support-access", "")).status).toBe(401);
    expect((await t.request("POST", "/api/v1/support-access", "", {})).status).toBe(401);
    expect((await t.request("DELETE", "/api/v1/support-access", "")).status).toBe(401);
  });
});

describe("the admin Users list's Support Access", () => {
  const administrator = { name: "Ada", email: "ada@adulting.example", password: "a long admin password" };

  async function listUsers(t: TestApp) {
    await createAdministrator(t.auth, administrator);
    const signedIn = await post(t.app, "/api/auth/sign-in/email", { email: administrator.email, password: administrator.password });
    const res = await t.request("GET", "/api/v1/admin/users", cookiesFrom(signedIn));
    expect(res.status).toBe(200);
    return ((await res.json()) as { users: AdminUser[] }).users;
  }

  it("shows whose is on, and until when", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.signUp("Blake", "blake@example.com");
    clockAt(new Date("2026-11-15T09:30:00Z"));
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});

    const users = await listUsers(t);

    expect(users.map((user) => [user.name, user.supportAccessEndsAt])).toEqual([
      ["Avery", "2026-11-16T09:30:00.000Z"],
      ["Blake", null],
    ]);
  });

  it("shows it off once it has ended", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const switchedOn = new Date("2026-11-15T09:30:00Z");
    clockAt(switchedOn);
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    vi.setSystemTime(new Date(switchedOn.getTime() + 25 * HOUR));

    const [user] = await listUsers(t);

    expect(user!.supportAccessEndsAt).toBeNull();
  });
});
