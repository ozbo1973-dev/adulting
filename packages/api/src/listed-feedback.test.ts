import { schema } from "@adulting/database";
import type { FeedbackStatus } from "@adulting/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loggedActions, signInAsAdministrator } from "./administrator-test-helpers";
import { householdOf } from "./households";
import type { ListedFeedback } from "./listed-feedback";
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

/** Avery, the Owner, with Blake as her Partner, and Ada, an Administrator. */
async function people() {
  const t = await testApp();
  later();
  const avery = await t.signUp("Avery", "avery@example.com");
  later();
  const blake = await t.signUp("Blake", "blake@example.com");
  await t.joinHousehold(avery, blake);
  const averysHousehold = (await householdOf(t.db, avery.id))!.id;

  const send = async (cookie: string, kind: string, message: string, page = "/dashboard") => {
    const res = await t.app.request("/api/v1/feedback", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie, "user-agent": browser },
      body: JSON.stringify({ kind, message, page }),
    });
    expect(res.status).toBe(201);
  };

  const markAs = (message: string, status: FeedbackStatus, issueUrl: string | null = null) =>
    t.db.update(schema.feedback).set({ status, issueUrl }).where(eq(schema.feedback.message, message));

  later();
  const ada = await signInAsAdministrator(t);

  const list = async (query = "", cookie = ada.cookie) => {
    const res = await t.request("GET", `/api/v1/admin/feedback${query}`, cookie);
    expect(res.status).toBe(200);
    return ((await res.json()) as { feedback: ListedFeedback[] }).feedback;
  };

  const newCount = async (cookie = ada.cookie) => {
    const res = await t.request("GET", "/api/v1/admin/feedback/new-count", cookie);
    expect(res.status).toBe(200);
    return ((await res.json()) as { count: number }).count;
  };

  return { ...t, avery, blake, ada, averysHousehold, send, markAs, list, newCount };
}

describe("the admin Feedback list", () => {
  it("lists every piece of Feedback, newest first, with its sender and their Household", async () => {
    const t = await people();
    await t.send(t.avery.cookie, "bug", "The total is off.", "/budget/2026-10");
    await t.send(t.blake.cookie, "idea", "Sort by name,\nplease.", "/vehicles");

    const feedback = await t.list();

    expect(feedback).toEqual([
      {
        id: expect.any(String),
        kind: "idea",
        message: "Sort by name,\nplease.",
        status: "new",
        issueUrl: null,
        page: "/vehicles",
        userAgent: browser,
        sentAt: expect.any(String),
        sender: { id: t.blake.id, name: "Blake", email: "blake@example.com" },
        household: { id: t.averysHousehold, name: "Avery's Household" },
      },
      expect.objectContaining({
        kind: "bug",
        message: "The total is off.",
        page: "/budget/2026-10",
        sender: { id: t.avery.id, name: "Avery", email: "avery@example.com" },
      }),
    ]);
  });

  it("shows the GitHub issue linked to it", async () => {
    const t = await people();
    await t.send(t.avery.cookie, "bug", "The total is off.");
    await t.markAs("The total is off.", "in_progress", "https://github.com/ozbo1973-dev/adulting/issues/1");

    const [feedback] = await t.list();

    expect(feedback).toMatchObject({
      status: "in_progress",
      issueUrl: "https://github.com/ozbo1973-dev/adulting/issues/1",
    });
  });

  it("is empty when nobody has sent any", async () => {
    const t = await people();

    expect(await t.list()).toEqual([]);
  });

  it("filters by status, by kind, and by both", async () => {
    const t = await people();
    await t.send(t.avery.cookie, "bug", "A new bug");
    await t.send(t.avery.cookie, "idea", "A new idea");
    await t.send(t.blake.cookie, "bug", "A closed bug");
    await t.send(t.blake.cookie, "other", "A seen other");
    await t.markAs("A closed bug", "closed");
    await t.markAs("A seen other", "seen");
    const messages = async (query: string) => (await t.list(query)).map((feedback) => feedback.message);

    expect(await messages("?status=new")).toEqual(["A new idea", "A new bug"]);
    expect(await messages("?kind=bug")).toEqual(["A closed bug", "A new bug"]);
    expect(await messages("?status=new&kind=bug")).toEqual(["A new bug"]);
    expect(await messages("?status=in_progress")).toEqual([]);
    expect(await messages("?status=closed&kind=idea")).toEqual([]);
    // An empty one, as a form's "All" option sends, is no filter.
    expect(await messages("?status=&kind=bug")).toEqual(["A closed bug", "A new bug"]);
    expect(await messages("?status=new&kind=")).toEqual(["A new idea", "A new bug"]);
  });

  it.each([
    ["a status that isn't one", "?status=open"],
    ["a kind that isn't one", "?kind=complaint"],
  ])("refuses %s", async (_, query) => {
    const t = await people();

    const res = await t.request("GET", `/api/v1/admin/feedback${query}`, t.ada.cookie);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_query" });
  });

  it("shows no sender once the sender is deleted", async () => {
    const t = await people();
    await t.send(t.blake.cookie, "bug", "The total is off.");

    const deleted = await t.request("POST", `/api/v1/admin/households/${t.averysHousehold}/delete-user`, t.ada.cookie, {
      userId: t.blake.id,
      email: t.blake.email,
    });

    expect(deleted.status).toBe(204);
    expect(await t.list()).toEqual([
      expect.objectContaining({
        message: "The total is off.",
        sender: null,
        household: { id: t.averysHousehold, name: "Avery's Household" },
      }),
    ]);
  });

  it("keeps the Household it was sent from after the sender leaves it", async () => {
    const t = await people();
    await t.send(t.blake.cookie, "bug", "The total is off.");

    const left = await t.request("POST", "/api/v1/household/leave", t.blake.cookie);

    expect(left.status).toBe(200);
    expect(await t.list()).toEqual([
      expect.objectContaining({
        sender: expect.objectContaining({ id: t.blake.id }),
        household: { id: t.averysHousehold, name: "Avery's Household" },
      }),
    ]);
  });

  it("shows no Household once the Household is deleted", async () => {
    const t = await people();
    await t.send(t.avery.cookie, "bug", "The total is off.");

    const deleted = await t.request("POST", `/api/v1/admin/households/${t.averysHousehold}/delete`, t.ada.cookie, {
      name: "Avery's Household",
    });

    expect(deleted.status).toBe(204);
    expect(await t.list()).toEqual([
      expect.objectContaining({ message: "The total is off.", sender: null, household: null }),
    ]);
  });

  it("isn't recorded in the Action log", async () => {
    const t = await people();
    await t.send(t.avery.cookie, "bug", "The total is off.");

    await t.list();
    await t.newCount();

    expect(await loggedActions(t, t.ada.cookie)).toEqual([]);
  });
});

describe("the count of New Feedback", () => {
  it("counts only Feedback that is New", async () => {
    const t = await people();
    expect(await t.newCount()).toBe(0);

    await t.send(t.avery.cookie, "bug", "A new bug");
    await t.send(t.blake.cookie, "idea", "A new idea");
    await t.send(t.blake.cookie, "other", "A seen other");
    await t.markAs("A seen other", "seen");

    expect(await t.newCount()).toBe(2);
  });
});

describe("the admin Feedback endpoints", () => {
  it.each(["/api/v1/admin/feedback", "/api/v1/admin/feedback/new-count"])(
    "refuse %s to a user and to anyone not signed in",
    async (path) => {
      const t = await people();

      const asUser = await t.request("GET", path, t.avery.cookie);
      const signedOut = await t.app.request(path);

      expect(asUser.status).toBe(403);
      expect(signedOut.status).toBe(401);
    },
  );
});
