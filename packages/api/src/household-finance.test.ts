import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { householdOf } from "./households";
import { sweepReminders } from "./reminders";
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
  const password = "correct horse battery";

  /** Signs in afresh, as a test that runs days on outlasts a session. */
  async function signIn(email: string) {
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, cookie: cookiesFrom(res) };
  }

  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return signIn(email);
  }

  function request(method: string, path: string, cookie: string, body?: unknown) {
    return app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** Moves `partnerId` into the Owner's Household as a Partner, as joining will (#133). */
  async function joinHousehold(partnerId: string, ownerId: string) {
    const household = (await householdOf(db, ownerId))!;
    await db
      .update(schema.householdMember)
      .set({ householdId: household.id, role: "partner" })
      .where(eq(schema.householdMember.userId, partnerId));
  }

  /** The pending sends of a Due Date: whom each is for, and when it's sent. */
  function sendsOf(dueDateId: string) {
    return db
      .select({ userId: schema.reminderDelivery.userId, sendAt: schema.reminderDelivery.sendAt })
      .from(schema.reminderDelivery)
      .where(eq(schema.reminderDelivery.dueDateId, dueDateId));
  }

  const mailer = { appUrl: origin, sendEmail: async () => "sent" as const };
  return { app, db, signUp, signIn, request, joinHousehold, sendsOf, sweep: () => sweepReminders(db, mailer) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

const rent = { title: "Rent", date: "2026-11-01", repeat: "monthly", amountCents: 185_000 };

describe("the Budget of a Household", () => {
  it("is shared by everyone in it, by list and by id", async () => {
    const { signUp, request, joinHousehold } = await setup();
    const owner = await signUp("Owner", "owner@example.com");
    const partner = await signUp("Partner", "partner@example.com");
    await joinHousehold(partner.id, owner.id);

    const collection = (await (await request("POST", "/api/v1/collections", owner.cookie, { name: "Home" })).json()) as { id: string };
    const account = (await (
      await request("POST", "/api/v1/accounts", owner.cookie, { name: "Checking", type: "checking", collectionId: collection.id })
    ).json()) as { id: string };

    const budget = (await (await request("GET", "/api/v1/budget", partner.cookie)).json()) as { collections: { id: string }[] };
    expect(budget.collections.map((each) => each.id)).toEqual([collection.id]);
    expect((await request("GET", `/api/v1/accounts/${account.id}`, partner.cookie)).status).toBe(200);
    const renamed = await request("PATCH", `/api/v1/accounts/${account.id}`, partner.cookie, { name: "Joint" });
    expect(await renamed.json()).toMatchObject({ name: "Joint" });
  });

  it("is hidden from another Household, by list and by id", async () => {
    const { signUp, request } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const collection = (await (await request("POST", "/api/v1/collections", avery.cookie, { name: "Home" })).json()) as { id: string };
    const account = (await (
      await request("POST", "/api/v1/accounts", avery.cookie, { name: "Checking", type: "checking", collectionId: collection.id })
    ).json()) as { id: string };

    const budget = (await (await request("GET", "/api/v1/budget", blake.cookie)).json()) as { collections: unknown[] };
    expect(budget.collections).toEqual([]);
    expect((await request("GET", `/api/v1/accounts/${account.id}`, blake.cookie)).status).toBe(404);
    expect((await request("PATCH", `/api/v1/accounts/${account.id}`, blake.cookie, { name: "Mine" })).status).toBe(404);
    expect((await request("DELETE", `/api/v1/collections/${collection.id}`, blake.cookie)).status).toBe(404);
  });
});

describe("a Household's Due Date Reminders", () => {
  it("are sent to everyone in it, whoever added the Due Date", async () => {
    const { signUp, signIn, request, joinHousehold, sendsOf, sweep } = await setup();
    const owner = await signUp("Owner", "owner@example.com");
    const partner = await signUp("Partner", "partner@example.com");
    await joinHousehold(partner.id, owner.id);

    const dueDate = (await (await request("POST", "/api/v1/due-dates", partner.cookie, rent)).json()) as { id: string };

    const sends = await sendsOf(dueDate.id);
    expect(sends.length).toBeGreaterThan(0);
    expect([...new Set(sends.map((send) => send.userId))].sort()).toEqual([owner.id, partner.id].sort());

    vi.setSystemTime(new Date("2026-10-29T15:00:00Z"));
    expect(await sweep()).toMatchObject({ sent: 2 });
    const { cookie: ownerCookie } = await signIn("owner@example.com");
    const { cookie: partnerCookie } = await signIn("partner@example.com");
    expect((await (await request("GET", "/api/v1/reminders", ownerCookie)).json()) as unknown[]).toHaveLength(1);
    expect((await (await request("GET", "/api/v1/reminders", partnerCookie)).json()) as unknown[]).toHaveLength(1);
  });

  it("move only the send of whoever saves when their Reminders are sent", async () => {
    const { signUp, request, joinHousehold, sendsOf } = await setup();
    const owner = await signUp("Owner", "owner@example.com");
    const partner = await signUp("Partner", "partner@example.com");
    await joinHousehold(partner.id, owner.id);
    const dueDate = (await (await request("POST", "/api/v1/due-dates", partner.cookie, rent)).json()) as { id: string };

    // The Owner's own send time moves the Owner's send of a Due Date the Partner added, and not the Partner's.
    await request("PATCH", "/api/v1/preferences", owner.cookie, { reminderSendTime: "18:00" });

    const sends = await sendsOf(dueDate.id);
    const timeOf = (userId: string) => sends.find((send) => send.userId === userId)!.sendAt.toISOString();
    expect(timeOf(owner.id)).toBe("2026-10-29T18:00:00.000Z");
    expect(timeOf(partner.id)).toBe("2026-10-29T08:00:00.000Z");
  });
});
