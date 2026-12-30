import { schema } from "@adulting/database";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loggedActions, signInAsAdministrator } from "./administrator-test-helpers";
import type { ListedFeedback } from "./listed-feedback";
import { testApp } from "./test-helpers";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

/** Past Better Auth's limit of three sign-ins in ten seconds. */
const later = () => vi.setSystemTime(Date.now() + 10_000);

const missing = "00000000-0000-4000-8000-000000000000";
const issue = "https://github.com/ozbo1973-dev/adulting/issues/12";

/** Avery, a user who has sent one piece of Feedback, and Ada, an Administrator. */
async function people() {
  const t = await testApp();
  later();
  const avery = await t.signUp("Avery", "avery@example.com");
  const sent = await t.request("POST", "/api/v1/feedback", avery.cookie, {
    kind: "bug",
    message: "The total is off.",
    page: "/dashboard",
  });
  expect(sent.status).toBe(201);
  later();
  const ada = await signInAsAdministrator(t);

  const list = async () => {
    const res = await t.request("GET", "/api/v1/admin/feedback", ada.cookie);
    expect(res.status).toBe(200);
    return ((await res.json()) as { feedback: ListedFeedback[] }).feedback;
  };
  const newCount = async () => {
    const res = await t.request("GET", "/api/v1/admin/feedback/new-count", ada.cookie);
    return ((await res.json()) as { count: number }).count;
  };
  const [feedback] = await list();
  const update = (body: unknown, id = feedback!.id, cookie = ada.cookie) =>
    t.request("PATCH", `/api/v1/admin/feedback/${id}`, cookie, body);
  const remove = (id = feedback!.id, cookie = ada.cookie) =>
    t.request("DELETE", `/api/v1/admin/feedback/${id}`, cookie);

  return { ...t, avery, ada, id: feedback!.id, list, newCount, update, remove };
}

describe("changing Feedback's status", () => {
  it("moves it to any status, back to an earlier one included, and the New count follows", async () => {
    const t = await people();
    expect(await t.newCount()).toBe(1);

    for (const status of ["closed", "in_progress", "seen", "new", "in_progress"] as const) {
      const res = await t.update({ status });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: t.id, status });
      expect((await t.list())[0]!.status).toBe(status);
    }

    expect(await t.newCount()).toBe(0);
    await t.update({ status: "new" });
    expect(await t.newCount()).toBe(1);
  });

  it("refuses a status that isn't one of the four", async () => {
    const t = await people();

    const res = await t.update({ status: "done" });

    expect(res.status).toBe(400);
    expect((await t.list())[0]!.status).toBe("new");
  });

  it("marks it updated when it changes", async () => {
    const t = await people();
    const updatedAt = async () =>
      (await t.db.select({ updatedAt: schema.feedback.updatedAt }).from(schema.feedback))[0]!.updatedAt;
    later();

    await t.update({ status: "seen" });

    expect(await updatedAt()).toEqual(new Date(Date.now()));
  });

  it("refuses an update that changes nothing", async () => {
    const t = await people();

    const res = await t.update({});

    expect(res.status).toBe(400);
    const body = (await res.json()) as { issues: { message: string }[] };
    expect(body.issues[0]!.message).toBe("Change the status or the link");
  });
});

describe("linking Feedback to a GitHub issue", () => {
  it("adds, changes and removes the link, leaving the status alone", async () => {
    const t = await people();

    expect((await t.update({ issueUrl: issue })).status).toBe(200);
    expect((await t.list())[0]).toMatchObject({ issueUrl: issue, status: "new" });

    const other = "https://github.com/ozbo1973-dev/adulting/issues/13";
    expect((await t.update({ issueUrl: `  ${other} ` })).status).toBe(200);
    expect((await t.list())[0]!.issueUrl).toBe(other);

    expect((await t.update({ issueUrl: "" })).status).toBe(200);
    expect((await t.list())[0]!.issueUrl).toBeNull();

    await t.update({ issueUrl: issue });
    expect((await t.update({ issueUrl: null })).status).toBe(200);
    expect((await t.list())[0]!.issueUrl).toBeNull();
  });

  it.each([
    "http://github.com/ozbo1973-dev/adulting/issues/12",
    "https://gitlab.com/ozbo1973-dev/adulting/issues/12",
    "https://github.com.evil.example/issues/12",
    "github.com/ozbo1973-dev/adulting/issues/12",
    "https://github.com/",
    "not a link",
  ])("refuses %s with a clear message", async (issueUrl) => {
    const t = await people();
    await t.update({ issueUrl: issue });

    const res = await t.update({ issueUrl });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { issues: { message: string }[] };
    expect(body.issues[0]!.message).toBe("Use a link to a GitHub issue, starting with https://github.com/");
    expect((await t.list())[0]!.issueUrl).toBe(issue);
  });
});

describe("deleting Feedback", () => {
  it("removes it for good, and from the New count", async () => {
    const t = await people();

    const res = await t.remove();

    expect(res.status).toBe(204);
    expect(await t.list()).toEqual([]);
    expect(await t.newCount()).toBe(0);
    expect((await t.remove()).status).toBe(404);
  });
});

describe("the admin Feedback handling endpoints", () => {
  it("give 404 for Feedback that no longer exists", async () => {
    const t = await people();

    expect((await t.update({ status: "seen" }, missing)).status).toBe(404);
    expect((await t.remove(missing)).status).toBe(404);
    expect((await t.update({ status: "seen" }, "not-an-id")).status).toBe(404);
    expect((await t.remove("not-an-id")).status).toBe(404);
  });

  it("refuse a user with 403, and change nothing", async () => {
    const t = await people();

    expect((await t.update({ status: "closed" }, t.id, t.avery.cookie)).status).toBe(403);
    expect((await t.remove(t.id, t.avery.cookie)).status).toBe(403);
    expect(await t.list()).toMatchObject([{ id: t.id, status: "new" }]);
  });

  it("aren't recorded in the Action log", async () => {
    const t = await people();

    await t.update({ status: "seen", issueUrl: issue });
    await t.remove();

    expect(await loggedActions(t, t.ada.cookie)).toEqual([]);
  });
});
