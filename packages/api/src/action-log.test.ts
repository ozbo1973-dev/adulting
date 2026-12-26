import { afterEach, describe, expect, it, vi } from "vitest";
import { loggedActions, signInAsAdministrator } from "./administrator-test-helpers";
import { testApp } from "./test-helpers";

afterEach(() => {
  vi.useRealTimers();
});

describe("the Action log", () => {
  it("records adding an Administrator: who, what, to whom and when", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const before = Date.now();

    await t.request("POST", "/api/v1/admin/administrators", ada.cookie, {
      name: "Grace",
      email: "grace@adulting.example",
    });

    const [entry, ...others] = await loggedActions(t, ada.cookie);
    expect(others).toEqual([]);
    expect(entry).toMatchObject({
      administratorEmail: ada.email,
      action: "added_administrator",
      subject: "grace@adulting.example",
    });
    expect(new Date(entry!.at).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(new Date(entry!.at).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("shows entries newest first, even those made in the same instant", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    vi.useFakeTimers({ toFake: ["Date"] });

    for (const email of [
      "first@adulting.example",
      "second@adulting.example",
      "third@adulting.example",
      "fourth@adulting.example",
    ]) {
      await t.request("POST", "/api/v1/admin/administrators", ada.cookie, { name: "New", email });
    }

    const entries = await loggedActions(t, ada.cookie);
    expect(entries.map((entry) => entry.subject)).toEqual([
      "fourth@adulting.example",
      "third@adulting.example",
      "second@adulting.example",
      "first@adulting.example",
    ]);
  });

  it("records nothing for a refused act", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);

    await t.request("POST", "/api/v1/admin/administrators", ada.cookie, { name: "Ada", email: ada.email });

    expect(await loggedActions(t, ada.cookie)).toEqual([]);
  });

  it("is for Administrators only", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    expect((await t.request("GET", "/api/v1/admin/actions", user.cookie)).status).toBe(403);
  });
});
