import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dashboard } from "./dashboard";
import { monthEndSeries } from "./month-end-series";
import type { ReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";
import { origin, testApp } from "./test-helpers";

async function setup() {
  const base = await testApp();
  const { app, db } = base;

  async function signUp(name: string, email: string) {
    const { cookie } = await base.signUp(name, email);
    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
    return cookie;
  }

  return { app, db, signUp };
}

/** Prints each Reminder email rather than sending it, as without a Resend key. */
const printingMailer: ReminderMailer = { appUrl: origin, sendEmail: async () => "printed" };

type App = Awaited<ReturnType<typeof setup>>["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function created(res: Response | Promise<Response>) {
  const response = await res;
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function dashboardOf(app: App, cookie: string) {
  const res = await send(app, "GET", "/api/v1/dashboard", cookie);
  return { status: res.status, body: (await res.json()) as Dashboard };
}

// Every dashboard is worked out at noon in Denver on Tuesday 2026-10-20.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T18:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/dashboard", () => {
  it("is empty for a fresh account, saying there are no finances or Vehicles to show", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const { status, body } = await dashboardOf(app, cookie);

    expect(status).toBe(200);
    expect(body).toEqual({
      today: "2026-10-20",
      timeZone: "America/Denver",
      finance: {
        month: "2026-10",
        hasAccounts: false,
        monthSummary: null,
        netWorth: null,
        netWorthSeries: [],
        investments: null,
        investmentsSeries: [],
      },
      dueDates: { hasDueDates: false, due: [] },
      vehicles: { hasVehicles: false, due: [], staleMileage: [] },
      appointments: [],
      reminders: { unreadCount: 0, unread: [] },
    });
  });

  it("highlights this month's savings and the estimated net worth, once there are Accounts with balances", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
    const account = (name: string, type: string) =>
      created(send(app, "POST", "/api/v1/accounts", cookie, { name, type, collectionId: personal.id }));
    const checking = await account("Checking", "checking");
    const card = await account("Card", "credit_card");

    // Accounts, but no balances or Budget Month yet.
    expect((await dashboardOf(app, cookie)).body.finance).toEqual({
      month: "2026-10",
      hasAccounts: true,
      monthSummary: null,
      netWorth: null,
      netWorthSeries: [],
      investments: null,
      investmentsSeries: [],
    });

    const salary = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Salary", type: "income" }));
    const groceries = await created(
      send(app, "POST", "/api/v1/categories", cookie, { name: "Groceries", type: "expense" }),
    );
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
    const transaction = (categoryId: string, amountCents: number) =>
      send(app, "POST", "/api/v1/transactions", cookie, {
        accountId: checking.id,
        categoryId,
        date: "2026-10-05",
        amountCents,
        description: "Entry",
      });
    await transaction(salary.id, 500_000);
    await transaction(groceries.id, 120_000);
    const snapshot = (accountId: string, date: string, amountCents: number) =>
      send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents });
    await snapshot(checking.id, "2026-09-30", 200_000);
    await snapshot(checking.id, "2026-10-15", 580_000);
    await snapshot(card.id, "2026-10-15", 30_000);

    expect((await dashboardOf(app, cookie)).body.finance).toEqual({
      month: "2026-10",
      hasAccounts: true,
      monthSummary: {
        incomeCents: 500_000,
        expenseCents: 120_000,
        savingsCents: 380_000,
        // Nothing planned yet, so all of it is unplanned.
        plan: { income: { plannedCents: 0, actualCents: 500_000 }, expense: { plannedCents: 0, actualCents: 120_000 } },
      },
      // 5,800 in checking less 300 owed on the card; up 3,500 on September's 2,000, with the card's first balance
      // in October counted from itself.
      netWorth: { assetsCents: 580_000, debtCents: 30_000, netWorthCents: 550_000, changeCents: 380_000 },
      netWorthSeries: [
        { month: "2026-09", cents: 200_000 },
        { month: "2026-10", cents: 550_000 },
      ],
      // No investment, retirement or insurance Accounts.
      investments: null,
      investmentsSeries: [],
    });
  });

  it("compares this month's planned income and expenses with its Transactions, over the whole Budget", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const collection = (name: string) => created(send(app, "POST", "/api/v1/collections", cookie, { name }));
    const personal = await collection("Personal");
    const business = await collection("Business");
    const account = (collectionId: string) =>
      created(send(app, "POST", "/api/v1/accounts", cookie, { name: "Checking", type: "checking", collectionId }));
    const personalChecking = await account(personal.id);
    const businessChecking = await account(business.id);
    const category = (name: string, type: string) =>
      created(send(app, "POST", "/api/v1/categories", cookie, { name, type }));
    const salary = await category("Salary", "income");
    const rent = await category("Rent", "expense");
    const gifts = await category("Gifts", "expense");
    const coffee = await category("Coffee", "expense");
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
    const plan = (categoryId: string, plannedCents: number) =>
      send(app, "PUT", `/api/v1/budget-months/2026-10/categories/${categoryId}`, cookie, { plannedCents });
    await plan(salary.id, 500_000);
    await plan(rent.id, 180_000);
    await plan(gifts.id, 20_000);
    // Gifts is archived, but still has its planned amount this month.
    await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, cookie, { archived: true });
    const transaction = (accountId: string, categoryId: string, amountCents: number) =>
      send(app, "POST", "/api/v1/transactions", cookie, {
        accountId,
        categoryId,
        date: "2026-10-05",
        amountCents,
        description: "Entry",
      });
    await transaction(personalChecking.id, salary.id, 300_000);
    await transaction(businessChecking.id, salary.id, 180_000);
    await transaction(personalChecking.id, rent.id, 180_000);
    // Coffee isn't planned this month, but its Transactions still count.
    await transaction(businessChecking.id, coffee.id, 5_000);

    expect((await dashboardOf(app, cookie)).body.finance.monthSummary?.plan).toEqual({
      income: { plannedCents: 500_000, actualCents: 480_000 },
      expense: { plannedCents: 200_000, actualCents: 185_000 },
    });
  });

  it("lists the Due Dates Overdue or Due Soon, the Overdue first, each earliest date first", async () => {
    const { app, db, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const dueDate = (body: Record<string, unknown>) => created(send(app, "POST", "/api/v1/due-dates", cookie, body));
    // Only a date passed since a Due Date was added can be Overdue, so these two are as if added on Aug 1.
    const water = await dueDate({ title: "Water bill", date: "2026-08-05", repeat: "monthly", amountCents: 6_800 });
    const phone = await dueDate({ title: "Phone", date: "2026-10-01" });
    for (const { id } of [water, phone]) {
      await db.update(schema.dueDate).set({ trackedSince: "2026-08-01" }).where(eq(schema.dueDate.id, id));
    }
    const card = await dueDate({
      title: "Card payment",
      date: "2026-10-22",
      repeat: "monthly",
      amountCents: 64_250,
      autopay: true,
    });
    const insurance = await dueDate({ title: "Insurance", date: "2026-10-21" });
    await dueDate({ title: "Property tax", date: "2026-12-01", amountCents: 412_000 });
    const paid = await dueDate({ title: "Paid early", date: "2026-10-21" });
    expect((await send(app, "PUT", `/api/v1/due-dates/${paid.id}/paid/2026-10-21`, cookie)).status).toBe(200);
    expect((await send(app, "PUT", `/api/v1/due-dates/${water.id}/paid/2026-09-05`, cookie)).status).toBe(200);

    expect((await dashboardOf(app, cookie)).body.dueDates).toEqual({
      hasDueDates: true,
      due: [
        // Aug 5 and Oct 5 unpaid, Sep 5 marked paid.
        {
          id: water.id,
          title: "Water bill",
          amountCents: 6_800,
          autopay: false,
          status: "overdue",
          date: "2026-08-05",
          moreDates: 1,
        },
        {
          id: phone.id,
          title: "Phone",
          amountCents: null,
          autopay: false,
          status: "overdue",
          date: "2026-10-01",
          moreDates: 0,
        },
        {
          id: insurance.id,
          title: "Insurance",
          amountCents: null,
          autopay: false,
          status: "due_soon",
          date: "2026-10-21",
          moreDates: 0,
        },
        {
          id: card.id,
          title: "Card payment",
          amountCents: 64_250,
          autopay: true,
          status: "due_soon",
          date: "2026-10-22",
          moreDates: 0,
        },
      ],
    });
  });

  it("says when Due Dates are none Due Soon or Overdue", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Property tax", date: "2026-12-01" }));

    expect((await dashboardOf(app, cookie)).body.dueDates).toEqual({ hasDueDates: true, due: [] });
  });

  it("lists active Vehicles with items Due Soon or Overdue, the Overdue first, and those with stale mileage", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const vehicle = (name: string) => created(send(app, "POST", "/api/v1/vehicles", cookie, { name }));
    const reading = (vehicleId: string, date: string, mileage: number) =>
      created(send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId, date, mileage }));
    const item = (vehicleId: string, body: Record<string, unknown>) =>
      created(send(app, "POST", "/api/v1/maintenance-items", cookie, { vehicleId, ...body }));

    // Read 49 days ago, so stale; registration 12 days off is Due Soon, the oil change 200 miles past is Overdue.
    const truck = await vehicle("Work truck");
    await reading(truck.id, "2026-09-01", 40_000);
    const registration = await item(truck.id, {
      name: "Registration",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-11-01",
    });
    const oilChange = await item(truck.id, { name: "Oil change", repeat: "one_time", dueMileage: 39_800 });
    await item(truck.id, { name: "Tires", repeat: "one_time", dueDate: "2027-06-01" });
    // Read today, with nothing due.
    const sedan = await vehicle("Sedan");
    await reading(sedan.id, "2026-10-20", 10_000);
    await item(sedan.id, { name: "Tires", repeat: "one_time", dueDate: "2027-06-01" });
    // No reading, so not stale.
    await vehicle("Bike rack");
    // Archived: long overdue and long unread, but off the dashboard.
    const van = await vehicle("Old van");
    await reading(van.id, "2025-01-01", 150_000);
    await item(van.id, { name: "Brakes", repeat: "one_time", dueDate: "2026-01-01" });
    await send(app, "PATCH", `/api/v1/vehicles/${van.id}`, cookie, { archived: true });

    expect((await dashboardOf(app, cookie)).body.vehicles).toEqual({
      hasVehicles: true,
      due: [
        {
          id: truck.id,
          name: "Work truck",
          items: [
            {
              id: oilChange.id,
              name: "Oil change",
              status: "overdue",
              nextDue: { date: null, mileage: 39_800, overridden: false },
            },
            {
              id: registration.id,
              name: "Registration",
              status: "due_soon",
              nextDue: { date: "2026-11-01", mileage: null, overridden: false },
            },
          ],
        },
      ],
      staleMileage: [
        { vehicleId: truck.id, name: "Work truck", latestMileage: { date: "2026-09-01", mileage: 40_000 }, days: 49 },
      ],
    });
  });

  it("has no Vehicles to show once every one is archived", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const van = await created(send(app, "POST", "/api/v1/vehicles", cookie, { name: "Old van" }));
    await send(app, "PATCH", `/api/v1/vehicles/${van.id}`, cookie, { archived: true });

    expect((await dashboardOf(app, cookie)).body.vehicles).toEqual({ hasVehicles: false, due: [], staleMileage: [] });
  });

  it("lists the next five Appointments yet to start, leaving out cancelled and done ones and archived Vehicles'", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const appointment = (title: string, date: string, time = "09:00") =>
      created(send(app, "POST", "/api/v1/appointments", cookie, { title, date, time, reminderMinutes: [] }));
    // Started this morning.
    await appointment("Haircut", "2026-10-20");
    const cancelled = await appointment("Dentist", "2026-10-21");
    await send(app, "PATCH", `/api/v1/appointments/${cancelled.id}`, cookie, { cancelled: true });
    const done = await appointment("Eye exam", "2026-10-21", "10:00");
    await send(app, "PATCH", `/api/v1/appointments/${done.id}`, cookie, { done: true });
    // For a Vehicle since archived, which is off the dashboard.
    const van = await created(send(app, "POST", "/api/v1/vehicles", cookie, { name: "Old van" }));
    await created(
      send(app, "POST", "/api/v1/appointments", cookie, {
        title: "Sell the van",
        date: "2026-10-21",
        time: "11:00",
        vehicleId: van.id,
        reminderMinutes: [],
      }),
    );
    await send(app, "PATCH", `/api/v1/vehicles/${van.id}`, cookie, { archived: true });
    // Added out of order: listed soonest first.
    for (const [title, date] of [
      ["Vet", "2026-10-26"],
      ["Oil change", "2026-10-22"],
      ["Physical", "2026-10-23"],
      ["Tax prep", "2026-10-27"],
      ["Tutor", "2026-10-24"],
      ["Plumber", "2026-10-25"],
    ]) {
      await appointment(title!, date!);
    }

    const { appointments } = (await dashboardOf(app, cookie)).body;

    expect(appointments.map((each) => each.title)).toEqual(["Oil change", "Physical", "Tutor", "Plumber", "Vet"]);
    expect(appointments[0]).toMatchObject({ date: "2026-10-22", time: "09:00", cancelled: false, done: false });
  });

  it("lists the latest five unread Reminders, with how many are unread in all", async () => {
    const { app, db, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    // Tomorrow afternoon, each reminded of a day before: this afternoon and evening.
    for (const hour of [13, 14, 15, 16, 17, 18, 19]) {
      await created(
        send(app, "POST", "/api/v1/appointments", cookie, {
          title: `Call ${hour}`,
          date: "2026-10-21",
          time: `${hour}:00`,
          reminderMinutes: [1440],
        }),
      );
    }
    vi.setSystemTime(new Date("2026-10-21T02:00:00Z"));
    expect(await sweepReminders(db, printingMailer)).toMatchObject({ sent: 7 });
    const inbox = (await (await send(app, "GET", "/api/v1/reminders", cookie)).json()) as {
      id: string;
      title: string;
    }[];
    const read = inbox.find((reminder) => reminder.title === "Call 19")!;
    await send(app, "PATCH", `/api/v1/reminders/${read.id}`, cookie, { read: true });

    const { reminders } = (await dashboardOf(app, cookie)).body;

    expect(reminders.unreadCount).toBe(6);
    expect(reminders.unread).toEqual(
      inbox
        .filter((reminder) => reminder.id !== read.id)
        .slice(0, 5)
        .map((reminder) => ({ ...reminder, read: false })),
    );
  });

  it("shows nothing of another user's", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", avery, { name: "Personal" }));
    await created(
      send(app, "POST", "/api/v1/accounts", avery, { name: "Checking", type: "checking", collectionId: personal.id }),
    );
    await created(send(app, "POST", "/api/v1/vehicles", avery, { name: "Blue Civic" }));
    await created(send(app, "POST", "/api/v1/due-dates", avery, { title: "Insurance", date: "2026-10-21" }));
    const blake = await signUp("Blake", "blake@example.com");

    const { body } = await dashboardOf(app, blake);

    expect(body.finance.hasAccounts).toBe(false);
    expect(body.vehicles.hasVehicles).toBe(false);
    expect(body.dueDates).toEqual({ hasDueDates: false, due: [] });
  });

  it("is for signed-in users only", async () => {
    const { app } = await setup();

    const res = await app.request("/api/v1/dashboard", { headers: { origin } });

    expect(res.status).toBe(401);
  });
});

describe("/api/v1/dashboard's Net Worth month-end series", () => {
  async function withAccounts() {
    const { app, db, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
    const joint = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Joint" }));
    const account = (name: string, type: string, collectionId: string) =>
      created(send(app, "POST", "/api/v1/accounts", cookie, { name, type, collectionId }));
    const checking = await account("Checking", "checking", personal.id);
    const card = await account("Card", "credit_card", joint.id);
    const brokerage = await account("Brokerage", "investment", joint.id);
    async function snapshot(accountId: string, date: string, amountCents: number) {
      expect(
        (await send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents })).status,
      ).toBe(201);
    }
    return { app, db, cookie, checking, card, brokerage, snapshot };
  }

  it("is Net Worth at each month-end from the first with a balance, counting Baselines and every Collection", async () => {
    const { app, cookie, checking, card, brokerage, snapshot } = await withAccounts();
    expect(
      (
        await send(app, "PUT", "/api/v1/baseline", cookie, {
          years: [
            {
              year: "2025",
              incomeCents: 0,
              expenseCents: 0,
              balances: [{ accountId: checking.id, amountCents: 100_000 }],
            },
          ],
        })
      ).status,
    ).toBe(200);
    await snapshot(checking.id, "2026-03-10", 150_000);
    // The card, in another Collection, is first recorded in June: a jump, not counted before.
    await snapshot(card.id, "2026-06-20", 20_000);
    await snapshot(brokerage.id, "2026-08-31", 50_000);
    await snapshot(brokerage.id, "2026-09-01", 60_000);

    const { netWorthSeries } = (await dashboardOf(app, cookie)).body.finance;

    expect(netWorthSeries).toEqual([
      { month: "2025-12", cents: 100_000 },
      { month: "2026-01", cents: 100_000 },
      { month: "2026-02", cents: 100_000 },
      { month: "2026-03", cents: 150_000 },
      { month: "2026-04", cents: 150_000 },
      { month: "2026-05", cents: 150_000 },
      { month: "2026-06", cents: 130_000 },
      { month: "2026-07", cents: 130_000 },
      { month: "2026-08", cents: 180_000 },
      { month: "2026-09", cents: 190_000 },
      { month: "2026-10", cents: 190_000 },
    ]);
    // Each point is what the Net Worth page shows for its month.
    for (const { month, cents } of netWorthSeries) {
      const page = (await (await send(app, "GET", `/api/v1/net-worth?month=${month}`, cookie)).json()) as {
        netWorthCents: number;
      };
      expect(page.netWorthCents).toBe(cents);
    }
  });

  it("keeps to the last 12 month-ends, ending this month", async () => {
    const { app, cookie, checking, snapshot } = await withAccounts();
    await snapshot(checking.id, "2024-05-01", 10_000);
    await snapshot(checking.id, "2025-11-30", 20_000);

    const { netWorthSeries } = (await dashboardOf(app, cookie)).body.finance;

    expect(netWorthSeries).toHaveLength(12);
    expect(netWorthSeries[0]).toEqual({ month: "2025-11", cents: 20_000 });
    expect(netWorthSeries.at(-1)).toEqual({ month: "2026-10", cents: 20_000 });
  });

  it("is one point when only this month has a balance", async () => {
    const { app, cookie, checking, snapshot } = await withAccounts();
    await snapshot(checking.id, "2026-10-01", 10_000);

    expect((await dashboardOf(app, cookie)).body.finance.netWorthSeries).toEqual([{ month: "2026-10", cents: 10_000 }]);
  });

  it("can be worked out for a subset of the Accounts", () => {
    const brokerage = {
      type: "investment" as const,
      snapshots: [
        { date: "2026-09-15", amountCents: 40_000 },
        { date: "2026-10-15", amountCents: 45_000 },
      ],
    };

    expect(monthEndSeries([brokerage], "2026-10")).toEqual([
      { month: "2026-09", cents: 40_000 },
      { month: "2026-10", cents: 45_000 },
    ]);
  });
});

describe("/api/v1/dashboard's Investments", () => {
  it("is the total of the investment, retirement and insurance Accounts and its change since last month's end", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
    const joint = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Joint" }));
    const account = (name: string, type: string, collectionId: string) =>
      created(send(app, "POST", "/api/v1/accounts", cookie, { name, type, collectionId }));
    const checking = await account("Checking", "checking", personal.id);
    const brokerage = await account("Brokerage", "investment", joint.id);
    const ira = await account("IRA", "retirement", personal.id);
    const policy = await account("Life policy", "insurance", joint.id);
    async function snapshot(accountId: string, date: string, amountCents: number) {
      expect(
        (await send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents })).status,
      ).toBe(201);
    }

    // Accounts of every type in view, but no balances yet.
    expect((await dashboardOf(app, cookie)).body.finance.investments).toBeNull();
    // A checking balance isn't an investment.
    await snapshot(checking.id, "2026-10-01", 900_000);
    expect((await dashboardOf(app, cookie)).body.finance.investments).toBeNull();

    expect(
      (
        await send(app, "PUT", "/api/v1/baseline", cookie, {
          years: [
            {
              // The IRA's balance on Dec 31 2025.
              year: "2025",
              incomeCents: 0,
              expenseCents: 0,
              balances: [{ accountId: ira.id, amountCents: 1_000_000 }],
            },
          ],
        })
      ).status,
    ).toBe(200);
    await snapshot(ira.id, "2026-10-10", 1_050_000);
    await snapshot(brokerage.id, "2026-09-15", 200_000);
    await snapshot(brokerage.id, "2026-10-15", 180_000);
    // First recorded this month: it counts in the total, and changes from its own first balance.
    await snapshot(policy.id, "2026-10-05", 300_000);
    await snapshot(policy.id, "2026-10-18", 310_000);

    // 10,500 + 1,800 + 3,100, in both Collections; up 500 on the IRA's Baseline balance, down 200 in the brokerage,
    // up 100 on the policy.
    expect((await dashboardOf(app, cookie)).body.finance.investments).toEqual({
      totalCents: 1_540_000,
      changeCents: 40_000,
    });
    // The Investments page's total on this month's last day.
    const page = (await (await send(app, "GET", "/api/v1/investments?date=2026-10-31", cookie)).json()) as {
      totalCents: number;
    };
    expect(page.totalCents).toBe(1_540_000);
  });
});

describe("/api/v1/dashboard's Investments month-end series", () => {
  it("is the investment, retirement and insurance Accounts' total at each month-end from the first with a balance", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
    const joint = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Joint" }));
    const account = (name: string, type: string, collectionId: string) =>
      created(send(app, "POST", "/api/v1/accounts", cookie, { name, type, collectionId }));
    const checking = await account("Checking", "checking", personal.id);
    const brokerage = await account("Brokerage", "investment", joint.id);
    const ira = await account("IRA", "retirement", personal.id);
    const policy = await account("Life policy", "insurance", joint.id);
    async function snapshot(accountId: string, date: string, amountCents: number) {
      expect(
        (await send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents })).status,
      ).toBe(201);
    }

    // A checking balance isn't an investment: still no series.
    await snapshot(checking.id, "2026-01-01", 900_000);
    expect((await dashboardOf(app, cookie)).body.finance.investmentsSeries).toEqual([]);

    await snapshot(ira.id, "2026-07-10", 1_000_000);
    await snapshot(brokerage.id, "2026-08-15", 200_000);
    await snapshot(ira.id, "2026-09-10", 1_050_000);
    await snapshot(policy.id, "2026-10-05", 300_000);

    const { investmentsSeries, investments } = (await dashboardOf(app, cookie)).body.finance;

    // From July, the first month with an investment balance, not January's checking one; across both Collections.
    expect(investmentsSeries).toEqual([
      { month: "2026-07", cents: 1_000_000 },
      { month: "2026-08", cents: 1_200_000 },
      { month: "2026-09", cents: 1_250_000 },
      { month: "2026-10", cents: 1_550_000 },
    ]);
    // The last point is the headline total.
    expect(investments?.totalCents).toBe(1_550_000);
  });

  it("is one point when only this month has an investment balance", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
    const ira = await created(
      send(app, "POST", "/api/v1/accounts", cookie, { name: "IRA", type: "retirement", collectionId: personal.id }),
    );
    const body = { accountId: ira.id, date: "2026-10-01", amountCents: 10_000 };
    expect((await send(app, "POST", "/api/v1/balance-snapshots", cookie, body)).status).toBe(201);

    expect((await dashboardOf(app, cookie)).body.finance.investmentsSeries).toEqual([
      { month: "2026-10", cents: 10_000 },
    ]);
  });
});
