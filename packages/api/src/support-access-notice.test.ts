import { afterEach, describe, expect, it, vi } from "vitest";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { cookiesFrom, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

afterEach(() => {
  vi.useRealTimers();
});

/** Starts a Support Access session as `userId`, as the admin area's "Use Adulting as them" does. */
function startViewing(t: TestApp, administratorCookie: string, userId: string) {
  return t.request("POST", `/api/v1/admin/users/${userId}/support-access-session`, administratorCookie, {});
}

/** Avery, with Support Access on and a time zone, and Ada the Administrator, signed in. */
async function averyAndAda(t: TestApp) {
  const avery = await t.signUp("Avery", "avery@example.com");
  await t.request("PATCH", "/api/v1/preferences", avery.cookie, { timeZone: "America/New_York" });
  await t.request("POST", "/api/v1/support-access", avery.cookie, {});
  const administrator = await signInAsAdministrator(t);
  return { avery, administrator };
}

type Notice = { notice: { administratorName: string; at: string; when: string } | null };

describe("telling a user their Support Access was used", () => {
  it("emails the user the Administrator's name and the time, in their time zone", async () => {
    const t = await testApp();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T14:30:00Z"));
    const { avery, administrator } = await averyAndAda(t);

    expect((await startViewing(t, administrator.cookie, avery.id)).status).toBe(200);

    const emails = t.outbox.filter((email) => email.to === "avery@example.com" && /Support Access/.test(email.subject));
    expect(emails).toHaveLength(1);
    expect(emails[0]!.text).toContain("Ada");
    expect(emails[0]!.text).toContain("Nov 15, 2026, 9:30 AM EST");
  });

  it("shows the user a banner naming the Administrator and the time, but not in the Administrator's session", async () => {
    const t = await testApp();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T14:30:00Z"));
    const { avery, administrator } = await averyAndAda(t);
    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).toBeNull();

    const viewing = cookiesFrom(await startViewing(t, administrator.cookie, avery.id));

    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).toEqual({
      administratorName: "Ada",
      at: "2026-11-15T14:30:00.000Z",
      when: "Nov 15, 2026, 9:30 AM EST",
    });
    expect((await t.get<Notice>("/api/v1/support-access-notice", viewing)).notice).toBeNull();
  });

  it("stays dismissed, until a later session shows a new one", async () => {
    const t = await testApp();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T14:30:00Z"));
    const { avery, administrator } = await averyAndAda(t);
    const viewing = cookiesFrom(await startViewing(t, administrator.cookie, avery.id));
    const { notice } = await t.get<Notice>("/api/v1/support-access-notice", avery.cookie);

    expect((await t.request("POST", "/api/v1/support-access-notice/dismiss", avery.cookie, { at: notice!.at })).status).toBe(200);
    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).toBeNull();

    await t.request("DELETE", "/api/v1/support-access-session", viewing);
    vi.setSystemTime(new Date("2026-11-15T16:00:00Z"));
    await startViewing(t, administrator.cookie, avery.id);

    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).toEqual({
      administratorName: "Ada",
      at: "2026-11-15T16:00:00.000Z",
      when: "Nov 15, 2026, 11:00 AM EST",
    });
  });

  it("isn't dismissed by dismissing an earlier one, shown before a later session started", async () => {
    const t = await testApp();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T14:30:00Z"));
    const { avery, administrator } = await averyAndAda(t);
    const viewing = cookiesFrom(await startViewing(t, administrator.cookie, avery.id));
    const { notice: shown } = await t.get<Notice>("/api/v1/support-access-notice", avery.cookie);
    await t.request("DELETE", "/api/v1/support-access-session", viewing);
    vi.setSystemTime(new Date("2026-11-15T16:00:00Z"));
    await startViewing(t, administrator.cookie, avery.id);

    await t.request("POST", "/api/v1/support-access-notice/dismiss", avery.cookie, { at: shown!.at });

    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).toMatchObject({ at: "2026-11-15T16:00:00.000Z" });
  });

  it("can't be dismissed by the Administrator during their session", async () => {
    const t = await testApp();
    const { avery, administrator } = await averyAndAda(t);
    const viewing = cookiesFrom(await startViewing(t, administrator.cookie, avery.id));
    const { notice } = await t.get<Notice>("/api/v1/support-access-notice", avery.cookie);

    const refused = await t.request("POST", "/api/v1/support-access-notice/dismiss", viewing, { at: notice!.at });

    expect(refused.status).toBe(403);
    expect((await t.get<Notice>("/api/v1/support-access-notice", avery.cookie)).notice).not.toBeNull();
  });

  it("creates no Reminder", async () => {
    const t = await testApp();
    const { avery, administrator } = await averyAndAda(t);

    await startViewing(t, administrator.cookie, avery.id);

    expect(await t.get("/api/v1/reminders", avery.cookie)).toEqual([]);
  });
});
