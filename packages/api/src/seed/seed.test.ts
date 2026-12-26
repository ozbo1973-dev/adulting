import { accountKind, isCashAccount, staleMileageDays, type AccountType } from "@adulting/shared";
import { describe, expect, it, vi } from "vitest";
import { cookiesFrom, linkIn, post, testApp, testSecret } from "../test-helpers";
import { DEMO_USER, seed } from ".";

async function setup() {
  // The seed hashes the demo password with Better Auth's scrypt, as `pnpm db:seed` does, so sign-in checks it with that.
  const { app, db, outbox } = await testApp({ auth: { passwordHashing: undefined } });
  return { app, db, outbox };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

function signIn(app: App, email: string, password: string) {
  return post(app, "/api/auth/sign-in/email", { email, password });
}

function me(app: App, cookie: string) {
  return app.request("/api/v1/me", { headers: { cookie } });
}

const today = new Date(2026, 9, 16);

describe("db:seed", () => {
  it("creates a verified demo user who can sign in with the demo password", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const res = await signIn(app, DEMO_USER.email, DEMO_USER.password);

    expect(res.status).toBe(200);
    expect(await (await me(app, cookiesFrom(res))).json()).toMatchObject({ email: "demo@adulting.local" });
  });

  it("gives the demo user a name and a time zone", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));

    expect(await (await me(app, cookie)).json()).toMatchObject({ name: "Demo User" });
    const preferences = await app.request("/api/v1/preferences", { headers: { cookie } });
    expect(await preferences.json()).toEqual({
      timeZone: "America/Denver",
      baselinePromptDismissed: null,
      dueSoonDays: null,
      dueSoonMiles: null,
      appointmentReminderMinutes: null,
      appointmentReminderEmails: null,
      reminderSendTime: null,
      maintenanceReminderEmails: null,
      dueDateReminderEmails: null,
    });
  });

  it("gives the demo user Collections of cash, liability and asset Accounts", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const budget = (await (await app.request("/api/v1/budget", { headers: { cookie } })).json()) as {
      collections: { name: string; accounts: { type: string; website: string | null }[] }[];
    };

    expect(budget.collections.map((collection) => collection.name)).toEqual(["Personal", "Rental property"]);
    const types = new Set(
      budget.collections.flatMap((collection) => collection.accounts.map((account) => account.type)),
    );
    expect(types).toEqual(
      new Set(["checking", "savings", "credit_card", "mortgage", "property", "investment", "retirement", "insurance"]),
    );
    expect(budget.collections[1]?.accounts.map((account) => account.type)).toEqual([
      "checking",
      "mortgage",
      "property",
    ]);
    const websites = budget.collections.flatMap((collection) =>
      collection.accounts.flatMap((account) => account.website ?? []),
    );
    expect(websites).toHaveLength(3);
    for (const website of websites) expect(new URL(website).hostname).toMatch(/\.example\.com$/);
  });

  it("gives every demo Account Balance Snapshots over the last few months, with liabilities paid down", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const budget = (await (await app.request("/api/v1/budget", { headers: { cookie } })).json()) as {
      collections: { accounts: { id: string }[] }[];
    };
    const accounts = await Promise.all(
      budget.collections
        .flatMap((collection) => collection.accounts)
        .map(async ({ id }) => {
          const res = await app.request(`/api/v1/accounts/${id}`, { headers: { cookie } });
          const account = (await res.json()) as {
            type: AccountType;
            snapshots: { date: string; amountCents: number; baseline: boolean }[];
          };
          // The Baseline's Dec 31 balances are seeded with the Baseline.
          return { ...account, snapshots: account.snapshots.filter((snapshot) => !snapshot.baseline) };
        }),
    );

    for (const account of accounts) {
      const dates = account.snapshots.map((snapshot) => snapshot.date);
      expect(dates.length).toBeGreaterThanOrEqual(4);
      expect(dates.every((date) => date >= "2026-04-01" && date <= "2026-10-16")).toBe(true);
    }
    const liabilities = accounts.filter((account) => accountKind(account.type) === "liability");
    expect(liabilities).toHaveLength(3);
    for (const { snapshots } of liabilities) {
      // Newest first: the newest balance owed is below the oldest.
      expect(snapshots[0]!.amountCents).toBeGreaterThan(0);
      expect(snapshots[0]!.amountCents).toBeLessThan(snapshots.at(-1)!.amountCents);
    }
  });

  it("gives the demo user income and expense Categories and the last 3 Budget Months, planned", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const categories = (await (await app.request("/api/v1/categories", { headers: { cookie } })).json()) as {
      type: string;
    }[];
    const months = (await (await app.request("/api/v1/budget-months", { headers: { cookie } })).json()) as {
      month: string;
    }[];
    const plans = await Promise.all(
      months.map(async ({ month }) => {
        const res = await app.request(`/api/v1/budget-months/${month}`, { headers: { cookie } });
        return (await res.json()) as { categories: { type: string; plannedCents: number }[] };
      }),
    );

    expect(new Set(categories.map((category) => category.type))).toEqual(new Set(["income", "expense"]));
    expect(months.map(({ month }) => month)).toEqual(["2026-08", "2026-09", "2026-10"]);
    for (const plan of plans) {
      expect(plan.categories.length).toBeGreaterThan(0);
      expect(plan.categories.some((category) => category.type === "income" && category.plannedCents > 0)).toBe(true);
      expect(plan.categories.some((category) => category.type === "expense" && category.plannedCents > 0)).toBe(true);
    }
  });

  it("gives the demo user Transactions in cash Accounts across the seeded months, with a card payment linked", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const budget = (await get("/api/v1/budget")) as {
      collections: { accounts: { id: string; name: string; type: AccountType }[] }[];
    };
    const accounts = budget.collections.flatMap((collection) => collection.accounts);
    const typeOf = (id: string) => accounts.find((account) => account.id === id)?.type;
    const transactions = (await get("/api/v1/transactions")) as {
      date: string;
      accountId: string;
      liabilityAccountId: string | null;
    }[];

    expect(transactions.every((transaction) => isCashAccount(typeOf(transaction.accountId)!))).toBe(true);
    // Nothing after the day the seed runs.
    expect(
      transactions.every((transaction) => transaction.date >= "2026-08-01" && transaction.date <= "2026-10-16"),
    ).toBe(true);
    const payments = transactions.filter((transaction) => transaction.liabilityAccountId !== null);
    expect(payments.map((payment) => typeOf(payment.liabilityAccountId!))).toContain("credit_card");
    for (const month of ["2026-08", "2026-09", "2026-10"]) {
      const { actuals } = (await get(`/api/v1/budget-months/${month}`)) as { actuals: unknown[] };
      expect(actuals.length).toBeGreaterThan(3);
    }
  });

  it("gives the demo user one archived Category, planned and used in past Budget Months only", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const archived = (await get("/api/v1/categories?archived=true")) as { id: string; archived: boolean }[];
    const planned = async (month: string) => {
      const { categories } = (await get(`/api/v1/budget-months/${month}`)) as {
        categories: { id: string; plannedCents: number }[];
      };
      return categories.find((category) => category.id === archived[0]!.id)?.plannedCents;
    };
    const used = (await get(`/api/v1/transactions?categoryId=${archived[0]!.id}`)) as { date: string }[];

    expect(archived).toHaveLength(1);
    expect(await planned("2026-08")).toBeGreaterThan(0);
    expect(await planned("2026-09")).toBeGreaterThan(0);
    // Not this month: it was archived before it started.
    expect(await planned("2026-10")).toBeUndefined();
    expect(used.length).toBeGreaterThan(0);
    expect(used.every((transaction) => transaction.date < "2026-10-01")).toBe(true);
  });

  it("gives the demo user Transfers out of cash Accounts, including one across Collections", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const budget = (await get("/api/v1/budget")) as {
      collections: { id: string; accounts: { id: string; type: AccountType; collectionId: string }[] }[];
    };
    const accounts = budget.collections.flatMap((collection) => collection.accounts);
    const accountOf = (id: string) => accounts.find((account) => account.id === id)!;
    const transfers = (await get("/api/v1/transfers")) as {
      date: string;
      fromAccountId: string;
      toAccountId: string;
    }[];

    expect(transfers.length).toBeGreaterThan(3);
    expect(transfers.every((transfer) => isCashAccount(accountOf(transfer.fromAccountId).type))).toBe(true);
    expect(transfers.every((transfer) => transfer.date >= "2026-08-01" && transfer.date <= "2026-10-16")).toBe(true);
    const kinds = new Set(transfers.map((transfer) => accountKind(accountOf(transfer.toAccountId).type)));
    expect(kinds).toEqual(new Set(["cash", "asset"]));
    expect(
      transfers.some(
        (transfer) => accountOf(transfer.fromAccountId).collectionId !== accountOf(transfer.toAccountId).collectionId,
      ),
    ).toBe(true);
  });

  it("gives the demo user 3 Baselines, for consecutive years ending the year before their first Budget Month", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const budget = (await get("/api/v1/budget")) as { collections: { accounts: { id: string; name: string }[] }[] };
    const nameOf = new Map(
      budget.collections.flatMap((collection) => collection.accounts).map((account) => [account.id, account.name]),
    );
    const { years } = (await get("/api/v1/baseline")) as {
      years: {
        year: string;
        incomeCents: number;
        expenseCents: number;
        balances: { accountId: string; amountCents: number }[];
      }[];
    };

    expect(years.map((baseline) => baseline.year)).toEqual(["2023", "2024", "2025"]);
    for (const baseline of years) {
      expect(baseline.incomeCents).toBeGreaterThan(0);
      expect(baseline.expenseCents).toBeGreaterThan(0);
    }
    const cashFlows = years.map((baseline) => baseline.incomeCents - baseline.expenseCents);
    expect(new Set(cashFlows).size).toBe(3);
    const balancesOf = years.map(
      (baseline) => new Map(baseline.balances.map((balance) => [nameOf.get(balance.accountId), balance.amountCents])),
    );
    // Worked back at the same monthly pace: a year's step is the same each year.
    const joint = balancesOf.map((balances) => balances.get("Wells Fargo Joint")!);
    expect(joint.every((amountCents) => amountCents > 0)).toBe(true);
    expect(joint[2]! - joint[1]!).toBe(joint[1]! - joint[0]!);
    // Its oldest snapshot, $14,820.13 on 2026-05-01, rising $312.50 a month: 4 months after the newest Dec 31.
    expect(joint[2]).toBe(1_482_013 - 4 * 31_250);
    expect(joint[1]! - joint[0]!).toBe(12 * 31_250);
    // Opened in the newest Baseline year at 0, so blank before it; one Account is never in the Baseline.
    expect(balancesOf.map((balances) => balances.get("Rental Checking"))).toEqual([undefined, undefined, 0]);
    expect(balancesOf.some((balances) => balances.has("Whole Life Policy"))).toBe(false);
    expect(balancesOf[2]!.size).toBe(nameOf.size - 1);
    expect(balancesOf[0]!.size).toBe(nameOf.size - 2);
  });

  it("gives the demo user two active Vehicles and one archived, with Mileage Readings, one of them stale", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    type Listed = { id: string; latestMileage: { date: string; mileage: number } | null };
    const active = (await get("/api/v1/vehicles")) as Listed[];
    const archived = (await get("/api/v1/vehicles?archived=true")) as Listed[];

    expect(active).toHaveLength(2);
    expect(archived).toHaveLength(1);
    // The seed runs on 2026-10-16: one Vehicle read within the last 30 days, one more than 30 days ago.
    expect(active.map((vehicle) => staleMileageDays(vehicle.latestMileage!, "2026-10-16"))).toEqual([
      undefined,
      expect.any(Number),
    ]);
    for (const vehicle of [...active, ...archived]) {
      const { readings } = (await get(`/api/v1/vehicles/${vehicle.id}`)) as { readings: { mileage: number }[] };
      expect(readings.length).toBeGreaterThan(1);
      // Newest first, and the odometer only goes up.
      const mileages = readings.map((reading) => reading.mileage);
      expect(mileages).toEqual([...mileages].sort((a, b) => b - a));
    }
  });

  it("gives the demo user Maintenance Items in each repeat mode, some Due Soon and some Overdue", async () => {
    // Statuses are worked out on the day the seed runs: noon on 2026-10-16 in the demo user's Denver.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-16T18:00:00Z"));
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const items = (await (await app.request("/api/v1/maintenance-items", { headers: { cookie } })).json()) as {
      repeat: string;
      status: string | null;
      nextDue: { overridden: boolean } | null;
    }[];
    vi.useRealTimers();

    expect(new Set(items.map((item) => item.repeat))).toEqual(new Set(["from_completion", "fixed_date", "one_time"]));
    const statuses = items.map((item) => item.status);
    expect(statuses).toContain("due_soon");
    expect(statuses).toContain("overdue");
    expect(statuses).toContain("done");
    // The archived Vehicle's item has nothing due.
    expect(statuses).toContain(null);
    expect(items.some((item) => item.nextDue?.overridden)).toBe(true);
  });

  it("gives the demo user Service Records, one completing several Maintenance Items and a one-off repair", async () => {
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const records = (await get("/api/v1/service-records")) as { maintenanceItems: unknown[] }[];

    const completed = records.map((record) => record.maintenanceItems.length);
    expect(Math.max(...completed)).toBeGreaterThan(1);
    expect(completed).toContain(0);
  });

  it("gives the demo user upcoming and past Appointments, one for a Maintenance Item", async () => {
    // Upcoming and past as of noon on 2026-10-16 in the demo user's Denver.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-16T18:00:00Z"));
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    type Listed = { timeZone: string; vehicle: unknown; maintenanceItem: unknown; cancelled: boolean };
    const upcoming = (await get("/api/v1/appointments?when=upcoming")) as Listed[];
    const past = (await get("/api/v1/appointments?when=past")) as Listed[];
    vi.useRealTimers();

    expect(upcoming.length).toBeGreaterThan(1);
    expect(past.length).toBeGreaterThan(0);
    expect([...upcoming, ...past].every((appointment) => appointment.timeZone === "America/Denver")).toBe(true);
    expect(upcoming.some((appointment) => appointment.maintenanceItem !== null)).toBe(true);
    expect(upcoming.some((appointment) => appointment.vehicle === null)).toBe(true);
    expect(upcoming.some((appointment) => appointment.cancelled)).toBe(true);
  });

  it("gives the demo user monthly, yearly and one-off Due Dates, some within their Reminder's days and so Due Soon", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-16T18:00:00Z"));
    const { app, db } = await setup();

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();
    const dueDates = (await get("/api/v1/due-dates")) as {
      repeat: string | null;
      account: unknown;
      category: { name: string } | null;
      reminderDays: number;
      nextDate: string | null;
      autopay: boolean;
      overdueDates: string[];
      status: string | null;
      dates: { paid: boolean; linkedTransaction: { id: string } | null }[];
    }[];
    const transactions = (await get("/api/v1/transactions")) as { id: string }[];
    vi.useRealTimers();

    expect(new Set(dueDates.map((dueDate) => dueDate.repeat))).toEqual(new Set(["monthly", "yearly", null]));
    expect(dueDates.some((dueDate) => dueDate.account !== null)).toBe(true);
    expect(dueDates.some((dueDate) => dueDate.category?.name === "Utilities")).toBe(true);
    const daysAhead = (date: string) => (Date.parse(date) - Date.parse("2026-10-16")) / 86_400_000;
    const within = dueDates.filter(
      (dueDate) => dueDate.nextDate !== null && daysAhead(dueDate.nextDate) <= dueDate.reminderDays,
    );
    expect(within.map((dueDate) => dueDate.repeat).sort()).toEqual(["monthly", "yearly"]);
    expect(dueDates.filter((dueDate) => dueDate.status === "due_soon")).toEqual(within);
    // One Overdue, listed first, for one date passed unpaid; and one on Autopay, whose passed dates aren't.
    expect(dueDates[0]).toMatchObject({ status: "overdue", overdueDates: [expect.any(String)], autopay: false });
    expect(dueDates.filter((dueDate) => dueDate.status === "overdue")).toHaveLength(1);
    expect(dueDates.filter((dueDate) => dueDate.autopay)).toMatchObject([{ repeat: "monthly", overdueDates: [] }]);
    // A paid date with its Transaction recorded, linked to it.
    const linked = dueDates.flatMap((dueDate) => dueDate.dates).filter((date) => date.linkedTransaction !== null);
    expect(linked).toMatchObject([{ paid: true }]);
    expect(transactions.map((transaction) => transaction.id)).toContain(linked[0]!.linkedTransaction!.id);
  });

  it("gives the demo user Reminders of their past Appointments and their items due, the latest Appointment's unread", async () => {
    const { app, db } = await setup();
    // Which Appointments are past depends on now, so now is the seed's today.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-16T18:00:00Z"));

    await seed({ db, secret: testSecret, today });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const get = async (path: string) => (await app.request(path, { headers: { cookie } })).json();

    // The items' Reminders are all sent as the seed adds them, so they tie, in no order that means anything.
    const reminders = (await get("/api/v1/reminders")) as { title: string; read: boolean }[];
    expect(reminders.map((reminder) => reminder.title).sort()).toEqual([
      "Brake inspection",
      "Cabin air filter is due soon",
      "Eye exam",
      "Home insurance premium is due",
      "Joint Citi Card payment is due",
      "Oil change is due soon",
      "Registration renewal is overdue",
      "Water bill is overdue",
    ]);
    expect(reminders.filter((reminder) => !reminder.read)).toMatchObject([{ title: "Eye exam" }]);
    expect(await get("/api/v1/reminders/unread-count")).toEqual({ count: 1 });
    vi.useRealTimers();
  });

  it("reminds of the card payment even when seeded early on a day it's 3 days out", async () => {
    const { app, db } = await setup();
    // 28 days before Nov 8 is Oct 11, so its next date is Nov 11; at 6 AM in Denver no send time has passed yet.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-08T13:00:00Z"));

    await seed({ db, secret: testSecret, today: new Date(2026, 10, 8) });
    const cookie = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    const reminders = (await (await app.request("/api/v1/reminders", { headers: { cookie } })).json()) as {
      title: string;
    }[];
    vi.useRealTimers();

    expect(reminders.map((reminder) => reminder.title)).toContain("Joint Citi Card payment is due");
  });

  it("recreates the demo user on each run and leaves other users untouched", async () => {
    const { app, db, outbox } = await setup();
    const other = { name: "Avery", email: "avery@example.com", password: "correct horse battery" };
    await post(app, "/api/auth/sign-up/email", other);
    await app.request(linkIn(outbox.at(-1)));
    const averySession = cookiesFrom(await signIn(app, other.email, other.password));

    await seed({ db, secret: testSecret, today });
    const firstDemoSession = cookiesFrom(await signIn(app, DEMO_USER.email, DEMO_USER.password));
    await seed({ db, secret: testSecret, today });

    const demo = await signIn(app, DEMO_USER.email, DEMO_USER.password);
    const users = await db.query.user.findMany();
    expect(demo.status).toBe(200);
    // Avery's session, and the user behind it, survived both runs.
    expect((await me(app, averySession)).status).toBe(200);
    expect(users.map((user) => user.email).sort()).toEqual(["avery@example.com", "demo@adulting.local"]);
    // The first run's demo user, and everything it owned, is gone.
    expect((await me(app, firstDemoSession)).status).toBe(401);
  });
});
