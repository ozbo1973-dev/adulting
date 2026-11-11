import { schema, type Database } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { syncCalendarEvents, type CalendarProvider } from "./calendar-sync";
import { scheduleDueDateReminders } from "./due-date-reminders";
import type { Email } from "./email";
import { householdOf } from "./households";
import type { ReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

const password = "correct horse battery";

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const mail = { failing: false };
  const sendEmail = async (email: Email) => {
    if (mail.failing) throw new Error("Resend is down");
    outbox.push(email);
  };
  const auth = createAuth({ db, baseURL: origin, secret: testSecret, sendEmail });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: () => ({ sendEmail, appUrl: origin }) });

  async function signIn(email: string) {
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, email, cookie: cookiesFrom(res) };
  }

  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return signIn(email);
  }

  const request = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  async function join(owner: { cookie: string }, person: { cookie: string; email: string }) {
    expect((await request("POST", "/api/v1/household/invites", owner.cookie, { email: person.email })).status).toBe(201);
    const token = linkIn(outbox.at(-1)).split("/invite/")[1]!;
    expect((await request("POST", "/api/v1/household/invites/accept", person.cookie, { token, confirmed: true })).status).toBe(200);
  }

  const mailer: ReminderMailer = { appUrl: origin, sendEmail: async () => "sent" };
  const sweep = () => sweepReminders(db, mailer);
  const get = async <T>(path: string, cookie: string) => (await (await request("GET", path, cookie)).json()) as T;

  const avery = await signUp("Avery", "avery@example.com");
  return { app, db, outbox, mail, signIn, signUp, request, join, sweep, get, avery };
}

/** Avery, with Blake in her Household as a Partner. */
async function withPartner() {
  const context = await setup();
  const blake = await context.signUp("Blake", "blake@example.com");
  await context.join(context.avery, blake);
  const { id: oldHouseholdId } = (await householdOf(context.db, context.avery.id))!;
  return { ...context, blake, oldHouseholdId };
}

const CREATED = new Date("2026-08-01T10:00:00Z");
const UPDATED = new Date("2026-08-02T10:00:00Z");
const dated = { createdAt: CREATED, updatedAt: UPDATED };

/** One of every kind of record the copy covers, each linked to the others, in the Household. */
async function seedRecords(db: Database, householdId: string, remindersSetBy: string | null) {
  await db
    .update(schema.household)
    .set({ dueSoonDays: 21, dueSoonMiles: 900, baselinePromptDismissed: true })
    .where(eq(schema.household.id, householdId));
  const [budget] = await db.insert(schema.budget).values({ householdId }).returning();
  const budgetId = budget!.id;
  const [collection] = await db.insert(schema.collection).values({ householdId, budgetId, name: "Everyday", ...dated }).returning();
  const [checking, card] = await db
    .insert(schema.account)
    .values([
      { householdId, collectionId: collection!.id, name: "Checking", type: "checking", ...dated },
      { householdId, collectionId: collection!.id, name: "Card", type: "credit_card", ...dated },
    ])
    .returning();
  const [baseline] = await db
    .insert(schema.baseline)
    .values({ householdId, budgetId, startMonth: "2025-01", incomeCents: 100, expenseCents: 50 })
    .returning();
  await db.insert(schema.balanceSnapshot).values([
    { householdId, accountId: checking!.id, date: "2025-12-31", amountCents: 7, baselineId: baseline!.id, ...dated },
    { householdId, accountId: checking!.id, date: "2026-02-01", amountCents: 9, ...dated },
  ]);
  const [groceries, retired] = await db
    .insert(schema.category)
    .values([
      { householdId, budgetId, name: "Groceries", type: "expense", ...dated },
      { householdId, budgetId, name: "Old", type: "expense", archivedAt: CREATED, ...dated },
    ])
    .returning();
  const [month] = await db.insert(schema.budgetMonth).values({ householdId, budgetId, month: "2026-08" }).returning();
  await db.insert(schema.budgetMonthCategory).values([
    { householdId, budgetMonthId: month!.id, categoryId: groceries!.id, plannedCents: 500 },
    { householdId, budgetMonthId: month!.id, categoryId: retired!.id, plannedCents: 25 },
  ]);
  const [payment] = await db
    .insert(schema.transaction)
    .values({
      householdId,
      accountId: checking!.id,
      categoryId: groceries!.id,
      liabilityAccountId: card!.id,
      date: "2026-08-10",
      amountCents: 1200,
      description: "Card payment",
      ...dated,
    })
    .returning();
  await db
    .insert(schema.transfer)
    .values({ householdId, fromAccountId: checking!.id, toAccountId: card!.id, date: "2026-08-11", amountCents: 300, description: "Move", ...dated });
  const [vehicle] = await db.insert(schema.vehicle).values({ householdId, name: "Truck", ...dated }).returning();
  await db.insert(schema.mileageReading).values({ householdId, vehicleId: vehicle!.id, date: "2026-08-03", mileage: 1000, ...dated });
  const [item] = await db
    .insert(schema.maintenanceItem)
    .values({ householdId, vehicleId: vehicle!.id, name: "Oil", repeat: "from_completion", intervalMonths: 6, lastDoneDate: "2026-08-04", ...dated })
    .returning();
  const [record] = await db
    .insert(schema.serviceRecord)
    .values({ householdId, vehicleId: vehicle!.id, date: "2026-08-04", mileage: 1100, shop: "Jiffy", ...dated })
    .returning();
  await db.insert(schema.serviceRecordItem).values({ householdId, serviceRecordId: record!.id, maintenanceItemId: item!.id });
  const [appointment] = await db
    .insert(schema.appointment)
    .values({
      householdId,
      title: "Service",
      date: "2099-01-01",
      time: "09:00",
      timeZone: "UTC",
      startsAt: new Date("2099-01-01T09:00:00Z"),
      vehicleId: vehicle!.id,
      maintenanceItemId: item!.id,
      reminderMinutes: [60],
      remindersSetBy,
      ...dated,
    })
    .returning();
  // August was paid; September and October weren't, so it's Overdue for those.
  const [rent] = await db
    .insert(schema.dueDate)
    .values({
      householdId,
      title: "Rent",
      date: "2026-08-10",
      repeat: "monthly",
      accountId: checking!.id,
      categoryId: groceries!.id,
      reminderDays: 3,
      autopay: false,
      trackedSince: "2026-08-01",
      ...dated,
    })
    .returning();
  await db.insert(schema.dueDatePaidDate).values({ dueDateId: rent!.id, date: "2026-08-10", transactionId: payment!.id, createdAt: CREATED });
  return { appointment: appointment!, vehicle: vehicle!, rent: rent! };
}

/** Every kind of record the ticket lists that has its Household's id, by the table holding it. */
const KINDS = {
  budget: schema.budget,
  collection: schema.collection,
  account: schema.account,
  baseline: schema.baseline,
  balanceSnapshot: schema.balanceSnapshot,
  category: schema.category,
  budgetMonth: schema.budgetMonth,
  budgetMonthCategory: schema.budgetMonthCategory,
  transaction: schema.transaction,
  transfer: schema.transfer,
  vehicle: schema.vehicle,
  mileageReading: schema.mileageReading,
  maintenanceItem: schema.maintenanceItem,
  serviceRecord: schema.serviceRecord,
  serviceRecordItem: schema.serviceRecordItem,
  appointment: schema.appointment,
  dueDate: schema.dueDate,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A row with what differs by design taken out: its ids and references, and its creation number. */
function contentOf(row: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(row).filter(([key, value]) => key !== "seq" && !(typeof value === "string" && UUID.test(value))));
}
const sortedContents = (rows: Record<string, unknown>[]) => rows.map((row) => JSON.stringify(contentOf(row))).sort();

async function rowsOf(db: Database, table: (typeof KINDS)[keyof typeof KINDS], householdId: string) {
  return (await db.select().from(table).where(eq(table.householdId, householdId))) as Record<string, unknown>[];
}

/** Avery and Blake sharing a Household full of records; Blake has just left it. */
async function afterBlakeLeaves(remindersSetBy: (ids: { avery: string; blake: string }) => string | null = () => null) {
  const context = await withPartner();
  const { db, request, avery, blake, oldHouseholdId } = context;
  const seeded = await seedRecords(db, oldHouseholdId, remindersSetBy({ avery: avery.id, blake: blake.id }));
  expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);
  const newHouseholdId = (await householdOf(db, blake.id))!.id;
  return { ...context, seeded, newHouseholdId };
}

describe("a Partner leaving", () => {
  it("gives them a new Household as its Owner, with a copy of the records, and no way to read the old one", async () => {
    const { request, get, avery, blake } = await withPartner();
    const vehicle = (await (await request("POST", "/api/v1/vehicles", avery.cookie, { name: "Civic" })).json()) as { id: string };

    const res = await request("POST", "/api/v1/household/leave", blake.cookie);

    expect(res.status).toBe(200);
    const seen = await get<{ role: string; members: { email: string }[] }>("/api/v1/household", blake.cookie);
    expect(seen.role).toBe("owner");
    expect(seen.members.map(({ email }) => email)).toEqual(["blake@example.com"]);
    const vehicles = await get<{ id: string; name: string }[]>("/api/v1/vehicles", blake.cookie);
    expect(vehicles.map(({ name }) => name)).toEqual(["Civic"]);
    expect(vehicles[0]!.id).not.toBe(vehicle.id);
    expect((await request("GET", `/api/v1/vehicles/${vehicle.id}`, blake.cookie)).status).toBe(404);
  });
});

describe("the copy", () => {
  it("matches the old Household, kind by kind, including its settings and dates", async () => {
    const { db, oldHouseholdId, newHouseholdId } = await afterBlakeLeaves();

    for (const [kind, table] of Object.entries(KINDS)) {
      const before = await rowsOf(db, table, oldHouseholdId);
      const after = await rowsOf(db, table, newHouseholdId);
      expect(before.length, kind).toBeGreaterThan(0);
      expect(sortedContents(after), kind).toEqual(sortedContents(before));
    }
    const [settings] = await db.select().from(schema.household).where(eq(schema.household.id, newHouseholdId));
    expect(settings).toMatchObject({ dueSoonDays: 21, dueSoonMiles: 900, baselinePromptDismissed: true });
  });

  it("copies each Due Date's paid dates, linked to the copy of its Transaction", async () => {
    const { db, newHouseholdId, seeded } = await afterBlakeLeaves();

    const copies = await db
      .select({
        date: schema.dueDatePaidDate.date,
        description: schema.transaction.description,
        transactionHousehold: schema.transaction.householdId,
        createdAt: schema.dueDatePaidDate.createdAt,
      })
      .from(schema.dueDatePaidDate)
      .innerJoin(schema.dueDate, eq(schema.dueDate.id, schema.dueDatePaidDate.dueDateId))
      .innerJoin(schema.transaction, eq(schema.transaction.id, schema.dueDatePaidDate.transactionId))
      .where(eq(schema.dueDate.householdId, newHouseholdId));
    expect(copies).toEqual([{ date: "2026-08-10", description: "Card payment", transactionHousehold: newHouseholdId, createdAt: CREATED }]);

    const originals = await db.select().from(schema.dueDatePaidDate).where(eq(schema.dueDatePaidDate.dueDateId, seeded.rent.id));
    expect(originals).toHaveLength(1);
  });

  it("links the copy's records to each other, not to the originals", async () => {
    const { db, newHouseholdId, seeded } = await afterBlakeLeaves();

    const [appointment] = await rowsOf(db, schema.appointment, newHouseholdId);
    const [vehicle] = await rowsOf(db, schema.vehicle, newHouseholdId);
    const [item] = await rowsOf(db, schema.maintenanceItem, newHouseholdId);
    expect(appointment!.vehicleId).toBe(vehicle!.id);
    expect(appointment!.maintenanceItemId).toBe(item!.id);
    expect(vehicle!.id).not.toBe(seeded.vehicle.id);

    const [completed] = await rowsOf(db, schema.serviceRecordItem, newHouseholdId);
    const [record] = await rowsOf(db, schema.serviceRecord, newHouseholdId);
    expect(completed).toMatchObject({ serviceRecordId: record!.id, maintenanceItemId: item!.id });
    expect(record!.vehicleId).toBe(vehicle!.id);

    const [transaction] = await rowsOf(db, schema.transaction, newHouseholdId);
    const accountIds = (await rowsOf(db, schema.account, newHouseholdId)).map(({ id }) => id);
    expect(accountIds).toContain(transaction!.accountId);
    expect(accountIds).toContain(transaction!.liabilityAccountId);
    const [baseline] = await rowsOf(db, schema.baseline, newHouseholdId);
    const baselineIds = (await rowsOf(db, schema.balanceSnapshot, newHouseholdId)).map(({ baselineId }) => baselineId);
    expect(baselineIds).toHaveLength(2);
    expect(baselineIds).toEqual(expect.arrayContaining([baseline!.id, null]));
  });

  it("keeps the order things were added in", async () => {
    const { db, request, get, avery, blake, oldHouseholdId } = await withPartner();
    for (const name of ["Second", "First", "Third"]) {
      await db.insert(schema.vehicle).values({ householdId: oldHouseholdId, name, ...dated });
    }

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    const names = async (cookie: string) => (await get<{ name: string }[]>("/api/v1/vehicles", cookie)).map(({ name }) => name);
    expect(await names(blake.cookie)).toEqual(await names(avery.cookie));
  });

  it("keeps an Appointment's lead times as the leaver's if they set them", async () => {
    const { db, blake, newHouseholdId } = await afterBlakeLeaves(({ blake: leaver }) => leaver);

    const [appointment] = await rowsOf(db, schema.appointment, newHouseholdId);
    expect(appointment!.remindersSetBy).toBe(blake.id);
  });

  it("keeps an Appointment's lead times, as the leaver's, if someone who stayed set them", async () => {
    const { db, blake, avery, oldHouseholdId, newHouseholdId } = await afterBlakeLeaves(({ avery: stays }) => stays);

    const [copy] = await rowsOf(db, schema.appointment, newHouseholdId);
    expect(copy).toMatchObject({ remindersSetBy: blake.id, reminderMinutes: [60] });
    const [original] = await rowsOf(db, schema.appointment, oldHouseholdId);
    expect(original!.remindersSetBy).toBe(avery.id);
  });

  it("leaves an Appointment's lead times unset if nobody set them", async () => {
    const { db, newHouseholdId } = await afterBlakeLeaves(() => null);

    const [copy] = await rowsOf(db, schema.appointment, newHouseholdId);
    expect(copy!.remindersSetBy).toBeNull();
  });

  it("leaves out past Reminders, pending invites and the other people", async () => {
    const { db, request, get, avery, blake, oldHouseholdId } = await withPartner();
    expect((await request("POST", "/api/v1/household/invites", avery.cookie, { email: "carol@example.com" })).status).toBe(201);
    await db.insert(schema.reminder).values({ userId: blake.id, householdId: oldHouseholdId, deliveryKey: "past", title: "Past", body: "..." });

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    expect(await get<unknown[]>("/api/v1/reminders", blake.cookie)).toEqual([]);
    expect(await get("/api/v1/reminders/unread-count", blake.cookie)).toEqual({ count: 0 });
    expect(await get("/api/v1/household", blake.cookie)).toMatchObject({
      invites: [],
      members: [{ email: "blake@example.com", role: "owner" }],
    });
  });

  it("is separate from then on, either way", async () => {
    const { db, request, get, avery, blake, oldHouseholdId, newHouseholdId } = await afterBlakeLeaves();
    const [original] = await rowsOf(db, schema.vehicle, oldHouseholdId);
    const [copy] = await rowsOf(db, schema.vehicle, newHouseholdId);
    const name = async (cookie: string, id: unknown) => (await get<{ name: string }>(`/api/v1/vehicles/${id as string}`, cookie)).name;

    expect((await request("PATCH", `/api/v1/vehicles/${original!.id as string}`, avery.cookie, { name: "Renamed by Avery" })).status).toBe(200);
    expect(await name(blake.cookie, copy!.id)).toBe("Truck");

    expect((await request("PATCH", `/api/v1/vehicles/${copy!.id as string}`, blake.cookie, { name: "Renamed by Blake" })).status).toBe(200);
    expect(await name(avery.cookie, original!.id)).toBe("Renamed by Avery");
  });
});

describe("Due status and Reminders of the copy", () => {
  it("has nothing Due Soon or Overdue that the original doesn't", async () => {
    const { db, get, avery, blake, newHouseholdId } = await afterBlakeLeaves();
    const dueDates = async (cookie: string) =>
      (await get<{ title: string; status: unknown; overdueDates: string[] }[]>("/api/v1/due-dates", cookie)).map(({ title, status, overdueDates }) => ({
        title,
        status,
        overdueDates,
      }));

    const original = await dueDates(avery.cookie);
    expect(original[0]!.overdueDates).toEqual(["2026-09-10", "2026-10-10"]);
    expect(await dueDates(blake.cookie)).toEqual(original);

    const [copy] = await rowsOf(db, schema.dueDate, newHouseholdId);
    expect(copy).toMatchObject({ createdAt: CREATED, trackedSince: "2026-08-01" });
  });

  it("sends nothing for what was already due, and sends what falls due from then on", async () => {
    const { db, signIn, sweep, get, blake, newHouseholdId } = await afterBlakeLeaves();

    // Worked out again later, as any edit does: still nothing for what was already due.
    await scheduleDueDateReminders(db, newHouseholdId, "all");
    await sweep();
    expect(await get<unknown[]>("/api/v1/reminders", blake.cookie)).toEqual([]);

    at("2026-11-08T12:00:00Z");
    const { cookie } = await signIn(blake.email);
    await sweep();
    const inbox = await get<{ title: string }[]>("/api/v1/reminders", cookie);
    expect(inbox.map(({ title }) => title)).toContain("Rent is due");
  });

  it("withdraws their pending sends for the old Household, leaving everyone else's", async () => {
    const { db, request, avery, blake, oldHouseholdId } = await withPartner();
    const sendAt = new Date("2099-01-01T00:00:00Z");
    await db.insert(schema.reminderDelivery).values([
      { userId: blake.id, householdId: oldHouseholdId, deliveryKey: "b", sendAt },
      { userId: avery.id, householdId: oldHouseholdId, deliveryKey: "a", sendAt },
    ]);

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    const rows = await db
      .select({ userId: schema.reminderDelivery.userId })
      .from(schema.reminderDelivery)
      .where(eq(schema.reminderDelivery.householdId, oldHouseholdId));
    expect(rows).toEqual([{ userId: avery.id }]);
  });
});

describe("Calendar Events", () => {
  async function withEvents() {
    const context = await withPartner();
    const { db, avery, blake, oldHouseholdId } = context;
    const seeded = await seedRecords(db, oldHouseholdId, null);
    const account = async (id: string, userId: string) => {
      await db.insert(schema.authAccount).values({ id, accountId: id, providerId: "google", userId, updatedAt: new Date() });
    };
    await account("blake-google", blake.id);
    await account("avery-google", avery.id);
    const row = { appointmentId: seeded.appointment.id, calendarId: "primary", idempotencyKey: "key", wanted: true, op: "upsert", state: "done" } as const;
    await db.insert(schema.calendarEvent).values([
      { ...row, userId: blake.id, accountId: "blake-google", providerEventId: "blake-event" },
      { ...row, userId: avery.id, accountId: "avery-google", providerEventId: "avery-event" },
    ]);
    return { ...context, seeded };
  }

  it("moves the leaver's to their copy of the Appointment, leaving the calendars of those who stay", async () => {
    const { db, request, get, avery, blake, seeded } = await withEvents();

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    const newHouseholdId = (await householdOf(db, blake.id))!.id;
    const [copy] = await rowsOf(db, schema.appointment, newHouseholdId);
    const [blakes] = await db.select().from(schema.calendarEvent).where(eq(schema.calendarEvent.userId, blake.id));
    expect(blakes).toMatchObject({ appointmentId: copy!.id, providerEventId: "blake-event", op: "upsert", state: "done", wanted: true });
    const [averys] = await db.select().from(schema.calendarEvent).where(eq(schema.calendarEvent.userId, avery.id));
    expect(averys).toMatchObject({ appointmentId: seeded.appointment.id, providerEventId: "avery-event", state: "done", wanted: true });

    const seenByBlake = await get<{ calendar: unknown }>(`/api/v1/appointments/${copy!.id as string}`, blake.cookie);
    expect(seenByBlake.calendar).toMatchObject({ status: "added", owner: { isCaller: true } });
  });

  it("deletes nothing from their calendar when either Household next syncs, and leaves no pending delete", async () => {
    const { db, request, blake, oldHouseholdId } = await withEvents();
    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);
    const newHouseholdId = (await householdOf(db, blake.id))!.id;
    const deleteEvent = vi.fn<CalendarProvider["deleteEvent"]>(async () => "done");
    const provider: CalendarProvider = { canWrite: () => true, upsertEvent: async () => ({ outcome: "failed" }), deleteEvent };

    await syncCalendarEvents(db, { google: provider }, newHouseholdId, null, null);
    await syncCalendarEvents(db, { google: provider }, oldHouseholdId, null, null);

    expect(deleteEvent).not.toHaveBeenCalled();
    const deletes = await db
      .select()
      .from(schema.calendarEvent)
      .where(and(eq(schema.calendarEvent.userId, blake.id), eq(schema.calendarEvent.op, "delete")));
    expect(deletes).toEqual([]);
  });

  it("shows the old Appointment as not on a calendar once the leaver's was the only one", async () => {
    const { db, request, get, avery, blake, oldHouseholdId } = await withPartner();
    const seeded = await seedRecords(db, oldHouseholdId, null);
    await db
      .insert(schema.authAccount)
      .values({ id: "blake-google", accountId: "blake-google", providerId: "google", userId: blake.id, updatedAt: new Date() });
    await db.insert(schema.calendarEvent).values({
      appointmentId: seeded.appointment.id,
      calendarId: "primary",
      idempotencyKey: "key",
      wanted: true,
      op: "upsert",
      state: "done",
      userId: blake.id,
      accountId: "blake-google",
    });

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    const seen = await get<{ calendar: unknown }>(`/api/v1/appointments/${seeded.appointment.id}`, avery.cookie);
    expect(seen.calendar).toBeNull();
  });
});

describe("removing a Partner", () => {
  it("gives them their own copy, and emails them", async () => {
    const { db, request, get, outbox, avery, blake, oldHouseholdId } = await withPartner();
    await seedRecords(db, oldHouseholdId, null);
    outbox.length = 0;

    const res = await request("DELETE", `/api/v1/household/partners/${blake.id}`, avery.cookie);

    expect(res.status).toBe(204);
    expect(await get("/api/v1/household", blake.cookie)).toMatchObject({ role: "owner", members: [{ email: blake.email }] });
    expect((await householdOf(db, blake.id))!.id).not.toBe(oldHouseholdId);
    expect(await get<unknown[]>("/api/v1/vehicles", blake.cookie)).toHaveLength(1);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: blake.email });
    expect(outbox[0]!.text).toContain("own Household");
    expect(outbox[0]!.text).toContain("copy");
    expect(await get("/api/v1/household", avery.cookie)).toMatchObject({ members: [{ email: avery.email }] });
  });

  it("still removes them if the email fails", async () => {
    const { request, get, mail, avery, blake } = await withPartner();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mail.failing = true;

    const res = await request("DELETE", `/api/v1/household/partners/${blake.id}`, avery.cookie);

    expect(res.status).toBe(204);
    expect(await get("/api/v1/household", blake.cookie)).toMatchObject({ role: "owner" });
    log.mockRestore();
  });

  it("is refused to a Partner, and for anyone not a Partner of the Household", async () => {
    const { request, signUp, avery, blake } = await withPartner();
    const stranger = await signUp("Carol", "carol@example.com");

    expect((await request("DELETE", `/api/v1/household/partners/${avery.id}`, blake.cookie)).status).toBe(403);
    expect((await request("DELETE", `/api/v1/household/partners/${avery.id}`, avery.cookie)).status).toBe(404);
    expect((await request("DELETE", `/api/v1/household/partners/${stranger.id}`, avery.cookie)).status).toBe(404);
    expect((await request("DELETE", "/api/v1/household/partners/nobody", avery.cookie)).status).toBe(404);
  });
});

describe("leaving", () => {
  it("sends no email", async () => {
    const { request, outbox, blake } = await withPartner();
    outbox.length = 0;

    expect((await request("POST", "/api/v1/household/leave", blake.cookie)).status).toBe(200);

    expect(outbox).toEqual([]);
  });

  it("is refused to an Owner with Partners", async () => {
    const { db, request, avery, oldHouseholdId } = await withPartner();

    const res = await request("POST", "/api/v1/household/leave", avery.cookie);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "has_partners", message: expect.stringContaining("Hand it over or remove them") });
    expect(await householdOf(db, avery.id)).toMatchObject({ id: oldHouseholdId, role: "owner" });
  });

  it("lets an Owner with no Partners leave, cancelling the old Household's invites", async () => {
    const { db, request, avery } = await setup();
    const { id: oldHouseholdId } = (await householdOf(db, avery.id))!;
    expect((await request("POST", "/api/v1/household/invites", avery.cookie, { email: "carol@example.com" })).status).toBe(201);

    expect((await request("POST", "/api/v1/household/leave", avery.cookie)).status).toBe(200);

    const [invite] = await db.select().from(schema.householdInvite).where(eq(schema.householdInvite.householdId, oldHouseholdId));
    expect(invite!.cancelledAt).not.toBeNull();
    expect((await householdOf(db, avery.id))!.id).not.toBe(oldHouseholdId);
  });

  it("changes nothing if copying fails partway", async () => {
    const { db, request, get, blake, oldHouseholdId } = await withPartner();
    await seedRecords(db, oldHouseholdId, null);
    await db.execute(sql`create function fail_copy() returns trigger language plpgsql as $$ begin raise exception 'copy failed'; end $$`);
    await db.execute(sql`create trigger fail_copy before insert on service_record_item for each row execute function fail_copy()`);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const households = async () => (await db.select({ id: schema.household.id }).from(schema.household)).length;
    const before = await households();

    const res = await request("POST", "/api/v1/household/leave", blake.cookie);

    log.mockRestore();
    expect(res.status).toBe(500);
    expect(await householdOf(db, blake.id)).toMatchObject({ id: oldHouseholdId, role: "partner" });
    expect(await households()).toBe(before);
    expect(await rowsOf(db, schema.vehicle, oldHouseholdId)).toHaveLength(1);
    expect(await get<unknown[]>("/api/v1/vehicles", blake.cookie)).toHaveLength(1);
  });
});
