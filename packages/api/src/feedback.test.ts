import { schema } from "@adulting/database";
import { FEEDBACK_MESSAGE_MAX_LENGTH } from "@adulting/validation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { householdOf } from "./households";
import { origin, testApp } from "./test-helpers";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

/** Past Better Auth's limit of three sign-ins in ten seconds. */
const later = () => vi.setSystemTime(Date.now() + 10_000);

const browser = "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0";

const bug = { kind: "bug", message: "The budget total is off by a cent.", page: "/budget/2026-10" };

/** Avery, the Owner, with Blake as her Partner. */
async function people() {
  const t = await testApp();
  later();
  const avery = await t.signUp("Avery", "avery@example.com");
  later();
  const blake = await t.signUp("Blake", "blake@example.com");
  await t.joinHousehold(avery, blake);
  const averysHousehold = (await householdOf(t.db, avery.id))!.id;

  const send = (cookie: string, body: unknown) =>
    t.app.request("/api/v1/feedback", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie, "user-agent": browser },
      body: JSON.stringify(body),
    });

  const stored = () => t.db.select().from(schema.feedback);

  return { ...t, avery, blake, averysHousehold, send, stored };
}

describe("Sending Feedback", () => {
  it("stores it with its sender, their Household, the page, the browser and status new", async () => {
    const { send, stored, avery, averysHousehold } = await people();

    const res = await send(avery.cookie, { ...bug, message: "  The budget total is off by a cent.  " });

    expect(res.status).toBe(201);
    expect(await stored()).toEqual([
      expect.objectContaining({
        senderId: avery.id,
        householdId: averysHousehold,
        kind: "bug",
        message: "The budget total is off by a cent.",
        page: "/budget/2026-10",
        userAgent: browser,
        status: "new",
        issueUrl: null,
      }),
    ]);
  });

  it("works for a Partner as for an Owner", async () => {
    const { send, stored, blake, averysHousehold } = await people();

    const res = await send(blake.cookie, { ...bug, kind: "idea" });

    expect(res.status).toBe(201);
    expect(await stored()).toEqual([
      expect.objectContaining({ senderId: blake.id, householdId: averysHousehold, kind: "idea" }),
    ]);
  });

  it.each([
    ["no kind", { message: bug.message, page: bug.page }],
    ["a kind that isn't one", { ...bug, kind: "complaint" }],
    ["no message", { kind: bug.kind, page: bug.page }],
    ["an empty message", { ...bug, message: "" }],
    ["a message of only spaces", { ...bug, message: "   \n  " }],
    ["a message over the limit", { ...bug, message: "x".repeat(FEEDBACK_MESSAGE_MAX_LENGTH + 1) }],
    ["no page", { kind: bug.kind, message: bug.message }],
  ])("refuses %s", async (_, body) => {
    const { send, stored, avery } = await people();

    const res = await send(avery.cookie, body);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_body" });
    expect(await stored()).toEqual([]);
  });

  it("takes a message right at the limit", async () => {
    const { send, avery } = await people();

    const res = await send(avery.cookie, { ...bug, message: "x".repeat(FEEDBACK_MESSAGE_MAX_LENGTH) });

    expect(res.status).toBe(201);
  });

  it("refuses someone signed out", async () => {
    const { send, stored } = await people();

    expect((await send("", bug)).status).toBe(401);
    expect(await stored()).toEqual([]);
  });

  it("refuses an Administrator", async () => {
    const t = await people();
    later();
    const ada = await signInAsAdministrator(t);

    const res = await t.send(ada.cookie, bug);

    expect(res.status).toBe(403);
    expect(await t.stored()).toEqual([]);
  });
});

describe("Feedback once its sender or Household is gone", () => {
  it("is kept with no sender when the sender is deleted", async () => {
    const t = await people();
    await t.send(t.blake.cookie, bug);
    later();
    const ada = await signInAsAdministrator(t);

    const deleted = await t.request("POST", `/api/v1/admin/households/${t.averysHousehold}/delete-user`, ada.cookie, {
      userId: t.blake.id,
      email: t.blake.email,
    });

    expect(deleted.status).toBe(204);
    expect(await t.stored()).toEqual([
      expect.objectContaining({ senderId: null, householdId: t.averysHousehold, message: bug.message }),
    ]);
  });

  it("is kept with no Household when the Household is deleted", async () => {
    const t = await people();
    await t.send(t.avery.cookie, bug);
    later();
    const ada = await signInAsAdministrator(t);

    const deleted = await t.request("POST", `/api/v1/admin/households/${t.averysHousehold}/delete`, ada.cookie, {
      name: "Avery's Household",
    });

    expect(deleted.status).toBe(204);
    expect(await t.stored()).toEqual([
      expect.objectContaining({ senderId: null, householdId: null, message: bug.message }),
    ]);
  });

  it("keeps the Household it was sent from when the sender leaves it", async () => {
    const t = await people();
    await t.send(t.blake.cookie, bug);

    const left = await t.request("POST", "/api/v1/household/leave", t.blake.cookie);

    expect(left.status).toBe(200);
    expect((await householdOf(t.db, t.blake.id))!.id).not.toBe(t.averysHousehold);
    expect(await t.stored()).toEqual([
      expect.objectContaining({ senderId: t.blake.id, householdId: t.averysHousehold }),
    ]);
  });
});
