import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it, onTestFinished } from "vitest";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
const LAST_MIGRATION_BEFORE_HOUSEHOLDS = "0027_due_date_paid_date_transaction";
const HOUSEHOLDS_MIGRATION = "0028_households";
const BUDGET_MIGRATION = "0029_budget_household";

/** A copy of the migrations that stops after `tag`. */
async function migrationsUpTo(tag: string) {
  const folder = await mkdtemp(join(tmpdir(), "adulting-pre-households-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  await cp(migrationsFolder, folder, { recursive: true });
  const journalFile = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalFile, "utf8")) as { entries: { tag: string }[] };
  const last = journal.entries.findIndex((entry) => entry.tag === tag);
  await writeFile(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, last + 1) }));
  return folder;
}

async function seedUser(client: PGlite, id: string) {
  await client.query(`INSERT INTO "user" (id, name, email) VALUES ($1, $1, $1 || '@example.com')`, [id]);
}

describe("the Households migration", () => {
  it("makes each user the Owner of their own Household, carrying over its settings", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsUpTo(LAST_MIGRATION_BEFORE_HOUSEHOLDS) });
    await seedUser(client, "avery");
    await seedUser(client, "blake");
    await seedUser(client, "casey"); // Never saved a preference.
    await client.query(
      `INSERT INTO user_preferences
        (user_id, time_zone, baseline_prompt_dismissed, due_soon_days, due_soon_miles, appointment_reminder_minutes,
         appointment_reminder_emails, reminder_send_time, maintenance_reminder_emails, due_date_reminder_emails)
       VALUES
        ('avery', 'America/Denver', true, 14, 250, '{30,60}', false, '07:30', false, true),
        ('blake', 'Europe/Paris', false, 45, 900, '{}', true, '18:00', true, false)`,
    );

    await migrate(db, { migrationsFolder });

    const households = await client.query<{ householdId: string }>(
      `SELECT m.user_id AS "userId", m.role, h.due_soon_days AS "days", h.due_soon_miles AS "miles",
              h.baseline_prompt_dismissed AS "dismissed", h.id AS "householdId"
       FROM household_member m JOIN household h ON h.id = m.household_id ORDER BY m.user_id`,
    );
    expect(households.rows).toEqual([
      { userId: "avery", role: "owner", days: 14, miles: 250, dismissed: true, householdId: expect.any(String) },
      { userId: "blake", role: "owner", days: 45, miles: 900, dismissed: false, householdId: expect.any(String) },
      { userId: "casey", role: "owner", days: null, miles: null, dismissed: null, householdId: expect.any(String) },
    ]);
    expect(new Set(households.rows.map((row) => row.householdId)).size).toBe(3);
    const personal = await client.query(
      `SELECT user_id AS "userId", time_zone AS "timeZone", appointment_reminder_minutes AS "minutes",
              appointment_reminder_emails AS "appointmentEmails", reminder_send_time AS "sendTime",
              maintenance_reminder_emails AS "maintenanceEmails", due_date_reminder_emails AS "dueDateEmails"
       FROM user_preferences ORDER BY user_id`,
    );
    expect(personal.rows).toEqual([
      {
        userId: "avery",
        timeZone: "America/Denver",
        minutes: [30, 60],
        appointmentEmails: false,
        sendTime: "07:30",
        maintenanceEmails: false,
        dueDateEmails: true,
      },
      {
        userId: "blake",
        timeZone: "Europe/Paris",
        minutes: [],
        appointmentEmails: true,
        sendTime: "18:00",
        maintenanceEmails: true,
        dueDateEmails: false,
      },
    ]);
  });
});

/** A user's records in the shape before they moved to the Household: each user with a Vehicle and everything hanging off it. */
async function seedRecords(client: PGlite, userId: string, suffix: string) {
  const vehicle = `00000000-0000-4000-8000-0000000000${suffix}`;
  const item = `00000000-0000-4000-8000-0000000001${suffix}`;
  const record = `00000000-0000-4000-8000-0000000002${suffix}`;
  const appointment = `00000000-0000-4000-8000-0000000003${suffix}`;
  await client.query(`INSERT INTO vehicle (id, user_id, name) VALUES ($1, $2, $2 || ' car')`, [vehicle, userId]);
  await client.query(`INSERT INTO mileage_reading (user_id, vehicle_id, date, mileage) VALUES ($1, $2, '2026-01-01', 1000)`, [
    userId,
    vehicle,
  ]);
  await client.query(
    `INSERT INTO maintenance_item (id, user_id, vehicle_id, name, repeat, due_date) VALUES ($1, $2, $3, 'Oil', 'one_time', '2026-02-01')`,
    [item, userId, vehicle],
  );
  await client.query(`INSERT INTO service_record (id, user_id, vehicle_id, date, mileage) VALUES ($1, $2, $3, '2026-01-02', 1100)`, [
    record,
    userId,
    vehicle,
  ]);
  await client.query(`INSERT INTO service_record_item (user_id, service_record_id, maintenance_item_id) VALUES ($1, $2, $3)`, [
    userId,
    record,
    item,
  ]);
  await client.query(
    `INSERT INTO appointment (id, user_id, title, date, time, time_zone, starts_at, vehicle_id, maintenance_item_id, reminder_minutes)
     VALUES ($1, $2, 'Service', '2026-03-01', '09:00', 'UTC', '2026-03-01T09:00:00Z', $3, $4, '{60}')`,
    [appointment, userId, vehicle, item],
  );
  await client.query(`INSERT INTO auth_account (id, account_id, provider_id, user_id, updated_at) VALUES ($1, $1, 'google', $2, now())`, [
    `account-${userId}`,
    userId,
  ]);
  await client.query(
    `INSERT INTO calendar_event (user_id, appointment_id, account_id, calendar_id, idempotency_key, wanted, op, state)
     VALUES ($1, $2, $3, 'primary', $4, true, 'upsert', 'done')`,
    [userId, appointment, `account-${userId}`, appointment],
  );
  return { vehicle, item, record, appointment };
}

/** A database with `users` in their Households, just before Vehicles and Appointments moved to the Household. */
async function databaseBeforeVehiclesMoved(...users: string[]) {
  const client = new PGlite();
  onTestFinished(() => client.close());
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: await migrationsUpTo(LAST_MIGRATION_BEFORE_HOUSEHOLDS) });
  for (const user of users) await seedUser(client, user);
  await migrate(db, { migrationsFolder: await migrationsUpTo(BUDGET_MIGRATION) });
  return { client, db };
}

describe("moving Vehicles and Appointments to the Household", () => {
  it("puts every record in its user's Household with every link intact, and leaves Calendar Events with their user", async () => {
    const { client, db } = await databaseBeforeVehiclesMoved("avery", "blake");
    const averys = await seedRecords(client, "avery", "aa");
    const blakes = await seedRecords(client, "blake", "bb");

    await migrate(db, { migrationsFolder });

    const households = await client.query<{ user_id: string; household_id: string }>(`SELECT user_id, household_id FROM household_member`);
    const householdOf = (userId: string) => households.rows.find((row) => row.user_id === userId)!.household_id;
    for (const [userId, ids] of [
      ["avery", averys],
      ["blake", blakes],
    ] as const) {
      const household = householdOf(userId);
      const inHousehold = `household_id = '${household}'`;
      const scalar = async (query: string) => (await client.query<{ n: number }>(query)).rows[0]!.n;
      expect(await scalar(`SELECT count(*)::int AS n FROM vehicle WHERE ${inHousehold} AND id = '${ids.vehicle}'`)).toBe(1);
      expect(await scalar(`SELECT count(*)::int AS n FROM mileage_reading WHERE ${inHousehold} AND vehicle_id = '${ids.vehicle}'`)).toBe(1);
      expect(await scalar(`SELECT count(*)::int AS n FROM maintenance_item WHERE ${inHousehold} AND id = '${ids.item}' AND vehicle_id = '${ids.vehicle}'`)).toBe(1);
      expect(await scalar(`SELECT count(*)::int AS n FROM service_record WHERE ${inHousehold} AND id = '${ids.record}' AND vehicle_id = '${ids.vehicle}'`)).toBe(1);
      expect(
        await scalar(
          `SELECT count(*)::int AS n FROM service_record_item WHERE ${inHousehold} AND service_record_id = '${ids.record}' AND maintenance_item_id = '${ids.item}'`,
        ),
      ).toBe(1);
      expect(
        await scalar(
          `SELECT count(*)::int AS n FROM appointment WHERE ${inHousehold} AND id = '${ids.appointment}' AND vehicle_id = '${ids.vehicle}' AND maintenance_item_id = '${ids.item}'`,
        ),
      ).toBe(1);
      expect(
        await scalar(`SELECT count(*)::int AS n FROM calendar_event WHERE user_id = '${userId}' AND appointment_id = '${ids.appointment}'`),
      ).toBe(1);
    }
    expect(householdOf("avery")).not.toBe(householdOf("blake"));
    // Nothing was lost.
    for (const table of ["vehicle", "mileage_reading", "maintenance_item", "service_record", "service_record_item", "appointment", "calendar_event"]) {
      expect((await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(2);
    }
  });

  it("still drops only the link from an Appointment when its Maintenance Item or Vehicle is deleted", async () => {
    const { client, db } = await databaseBeforeVehiclesMoved("avery");
    const { vehicle, item, appointment } = await seedRecords(client, "avery", "aa");
    await migrate(db, { migrationsFolder });
    const links = async () =>
      (
        await client.query(
          `SELECT vehicle_id AS "vehicleId", maintenance_item_id AS "itemId", household_id IS NOT NULL AS "inHousehold" FROM appointment WHERE id = $1`,
          [appointment],
        )
      ).rows;

    await client.query(`DELETE FROM maintenance_item WHERE id = $1`, [item]);
    expect(await links()).toEqual([{ vehicleId: vehicle, itemId: null, inHousehold: true }]);

    await client.query(`DELETE FROM vehicle WHERE id = $1`, [vehicle]);
    expect(await links()).toEqual([{ vehicleId: null, itemId: null, inHousehold: true }]);
  });

  it("deletes a Household with its Appointments linked to its Maintenance Items", async () => {
    const { client, db } = await databaseBeforeVehiclesMoved("avery");
    await seedRecords(client, "avery", "aa");
    await migrate(db, { migrationsFolder });

    await client.query(`DELETE FROM household`);

    for (const table of ["appointment", "vehicle", "maintenance_item", "service_record"]) {
      expect((await client.query(`SELECT 1 FROM ${table}`)).rows, table).toEqual([]);
    }
  });
});

/** The ids seeded for one user, by finance table. */
type SeededFinance = Record<string, string[]>;

/** Gives `userId` one of every finance record, in the shape from before the Budget moved to the Household. */
async function seedFinance(client: PGlite, userId: string): Promise<SeededFinance> {
  async function insert(table: string, values: Record<string, unknown>) {
    const columns = Object.keys(values);
    const placeholders = ["$1", ...columns.map((_, index) => `$${index + 2}`)];
    const res = await client.query<{ id: string }>(
      `INSERT INTO "${table}" (${["user_id", ...columns].join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING id`,
      [userId, ...Object.values(values)],
    );
    return res.rows[0]!.id;
  }
  const budget = await insert("budget", {});
  const collection = await insert("collection", { budget_id: budget, name: "Personal" });
  const cash = await insert("account", { collection_id: collection, name: "Checking", type: "checking" });
  const card = await insert("account", { collection_id: collection, name: "Card", type: "credit_card" });
  const baseline = await insert("baseline", { budget_id: budget, start_month: "2024-01", income_cents: 100, expense_cents: 50 });
  const snapshot = await insert("balance_snapshot", { account_id: cash, date: "2025-01-01", amount_cents: 5000 });
  const baselineSnapshot = await insert("balance_snapshot", {
    account_id: card,
    date: "2024-12-31",
    amount_cents: 700,
    baseline_id: baseline,
  });
  const income = await insert("category", { budget_id: budget, name: "Pay", type: "income" });
  const expense = await insert("category", { budget_id: budget, name: "Bills", type: "expense" });
  const month = await insert("budget_month", { budget_id: budget, month: "2025-01" });
  await client.query(
    `INSERT INTO budget_month_category (user_id, budget_month_id, category_id, planned_cents) VALUES ($1, $2, $3, 900)`,
    [userId, month, expense],
  );
  const transaction = await insert("transaction", {
    account_id: cash,
    category_id: expense,
    liability_account_id: card,
    date: "2025-01-05",
    amount_cents: 300,
    description: "Card payment",
  });
  const transfer = await insert("transfer", { from_account_id: cash, to_account_id: card, date: "2025-01-06", amount_cents: 40 });
  const dueDate = await insert("due_date", {
    title: "Card",
    date: "2025-02-01",
    account_id: card,
    category_id: expense,
    reminder_days: 3,
    tracked_since: "2025-01-01",
  });
  await client.query(`INSERT INTO due_date_paid_date (due_date_id, date, transaction_id) VALUES ($1, '2025-02-01', $2)`, [
    dueDate,
    transaction,
  ]);
  return {
    budget: [budget],
    collection: [collection],
    account: [cash, card],
    baseline: [baseline],
    balance_snapshot: [snapshot, baselineSnapshot],
    category: [income, expense],
    budget_month: [month],
    transaction: [transaction],
    transfer: [transfer],
    due_date: [dueDate],
  };
}

/** The ids of the Household's records in `table`, sorted. */
async function householdIds(client: PGlite, table: string, householdId: string) {
  const res = await client.query<{ id: string }>(`SELECT id FROM "${table}" WHERE household_id = $1`, [householdId]);
  return res.rows.map((row) => row.id).sort();
}

async function householdOfUser(client: PGlite, userId: string) {
  const res = await client.query<{ id: string }>(`SELECT household_id AS id FROM household_member WHERE user_id = $1`, [userId]);
  return res.rows[0]!.id;
}

/** A database with two users and their finance records, just before the Budget moved to the Household. */
async function databaseBeforeBudgetMoved() {
  const client = new PGlite();
  onTestFinished(() => client.close());
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: await migrationsUpTo(LAST_MIGRATION_BEFORE_HOUSEHOLDS) });
  await seedUser(client, "avery");
  await seedUser(client, "blake");
  await migrate(db, { migrationsFolder: await migrationsUpTo(HOUSEHOLDS_MIGRATION) });
  const records = { avery: await seedFinance(client, "avery"), blake: await seedFinance(client, "blake") };
  return { client, db, records };
}

describe("moving the Budget to the Household", () => {
  it("finds every finance record in its user's Household, with every link intact", async () => {
    const { client, db, records } = await databaseBeforeBudgetMoved();

    await migrate(db, { migrationsFolder });

    for (const user of ["avery", "blake"] as const) {
      const householdId = await householdOfUser(client, user);
      for (const [table, ids] of Object.entries(records[user])) {
        expect(await householdIds(client, table, householdId), `${user}'s ${table}`).toEqual([...ids].sort());
      }
    }
    // Composite-keyed children, joined through their Household: a broken link would drop the row.
    const links = await client.query(
      `SELECT m.user_id AS "userId",
              (SELECT count(*) FROM budget_month_category bmc
                 JOIN budget_month bm ON bm.id = bmc.budget_month_id AND bm.household_id = bmc.household_id
                 JOIN category c ON c.id = bmc.category_id AND c.household_id = bmc.household_id
                WHERE bmc.household_id = m.household_id)::int AS plan,
              (SELECT count(*) FROM balance_snapshot s
                 JOIN account a ON a.id = s.account_id AND a.household_id = s.household_id
                WHERE s.household_id = m.household_id)::int AS snapshots,
              (SELECT count(*) FROM "transaction" t
                 JOIN account a ON a.id = t.account_id AND a.household_id = t.household_id
                 JOIN account l ON l.id = t.liability_account_id AND l.household_id = t.household_id
                 JOIN category c ON c.id = t.category_id AND c.household_id = t.household_id
                WHERE t.household_id = m.household_id)::int AS transactions,
              (SELECT count(*) FROM due_date_paid_date p
                 JOIN due_date d ON d.id = p.due_date_id
                 JOIN "transaction" t ON t.id = p.transaction_id AND t.household_id = d.household_id
                WHERE d.household_id = m.household_id)::int AS paid
       FROM household_member m ORDER BY m.user_id`,
    );
    expect(links.rows).toEqual([
      { userId: "avery", plan: 1, snapshots: 2, transactions: 1, paid: 1 },
      { userId: "blake", plan: 1, snapshots: 2, transactions: 1, paid: 1 },
    ]);
  });

  it("gives a user who had no Household one, so their records aren't lost", async () => {
    const { client, db, records } = await databaseBeforeBudgetMoved();
    await client.query(`DELETE FROM household_member WHERE user_id = 'blake'`);

    await migrate(db, { migrationsFolder });

    const householdId = await householdOfUser(client, "blake");
    expect(await householdIds(client, "account", householdId)).toEqual([...records.blake.account!].sort());
    const roles = await client.query(`SELECT role FROM household_member WHERE user_id = 'blake'`);
    expect(roles.rows).toEqual([{ role: "owner" }]);
  });

  it("still keeps a child record to its parent's Household", async () => {
    const { client, db, records } = await databaseBeforeBudgetMoved();

    await migrate(db, { migrationsFolder });

    const blakes = await householdOfUser(client, "blake");
    await expect(
      client.query(`INSERT INTO account (household_id, collection_id, name, type) VALUES ($1, $2, 'X', 'checking')`, [
        blakes,
        records.avery.collection![0],
      ]),
    ).rejects.toThrow(/account_collection_fk/);
  });

  it("drops only the Due Date's link when its Account is deleted", async () => {
    const { client, db, records } = await databaseBeforeBudgetMoved();
    await migrate(db, { migrationsFolder });
    const [cash, card] = records.avery.account!;
    const householdId = await householdOfUser(client, "avery");
    // The Transaction and Transfer hold the Accounts, so they go first.
    await client.query(`DELETE FROM "transaction" WHERE account_id = $1`, [cash]);
    await client.query(`DELETE FROM transfer WHERE from_account_id = $1`, [cash]);

    await client.query(`DELETE FROM account WHERE id = $1`, [card]);

    const dueDate = await client.query(
      `SELECT household_id AS "householdId", account_id AS "accountId" FROM due_date WHERE id = $1`,
      [records.avery.due_date![0]],
    );
    expect(dueDate.rows).toEqual([{ householdId, accountId: null }]);
  });
});

describe("the Reminders-per-person migration", () => {
  it("gives each existing send and Reminder its person's Household, and an Appointment's lead times to its Owner", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsUpTo("0030_vehicles_appointments_household") });
    await seedUser(client, "avery");
    const household = "11111111-1111-4111-8111-111111111111";
    await client.query(`INSERT INTO household (id) VALUES ($1)`, [household]);
    await client.query(`INSERT INTO household_member (user_id, household_id, role) VALUES ('avery', $1, 'owner')`, [household]);
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO appointment (household_id, title, date, time, time_zone, starts_at, reminder_minutes)
       VALUES ($1, 'Dentist', '2026-10-22', '09:30', 'America/Denver', now(), '{120}') RETURNING id`,
      [household],
    );
    const appointment = inserted.rows[0]!.id;
    await client.query(
      `INSERT INTO reminder_delivery (user_id, delivery_key, appointment_id, send_at) VALUES ('avery', 'appointment:k', $1, now())`,
      [appointment],
    );
    await client.query(`INSERT INTO reminder (user_id, delivery_key, title, body) VALUES ('avery', 'appointment:k', 'Dentist', 'Soon')`);

    await migrate(db, { migrationsFolder });

    const householdsOf = async (table: string) =>
      (await client.query<{ household_id: string }>(`SELECT household_id FROM ${table}`)).rows.map((row) => row.household_id);
    expect(await householdsOf("reminder_delivery")).toEqual([household]);
    expect(await householdsOf("reminder")).toEqual([household]);
    expect((await client.query(`SELECT reminders_set_by AS "setBy" FROM appointment`)).rows).toEqual([{ setBy: "avery" }]);

    // The same send can now go to a second person.
    await seedUser(client, "blake");
    await client.query(
      `INSERT INTO reminder_delivery (user_id, household_id, delivery_key, appointment_id, send_at) VALUES ('blake', $1, 'appointment:k', $2, now())`,
      [household, appointment],
    );
    expect((await client.query(`SELECT 1 FROM reminder_delivery`)).rows).toHaveLength(2);
  });
});

describe("the migration recording when each person joined their Household", () => {
  it("gives a Partner when they joined, the Owner of a copy when it was copied, and any other Owner nothing", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsUpTo("0033_household_copied_at") });
    for (const id of ["avery", "blake", "casey"]) await seedUser(client, id);
    const original = "11111111-1111-4111-8111-111111111111";
    const copy = "22222222-2222-4222-8222-222222222222";
    await client.query(`INSERT INTO household (id) VALUES ($1)`, [original]);
    await client.query(`INSERT INTO household (id, copied_at) VALUES ($1, '2026-10-05T09:00:00Z')`, [copy]);
    await client.query(
      `INSERT INTO household_member (user_id, household_id, role, created_at) VALUES
        ('avery', $1, 'owner', '2026-10-01T09:00:00Z'),
        ('blake', $1, 'partner', '2026-10-03T09:00:00Z'),
        ('casey', $2, 'owner', '2026-10-05T09:00:00Z')`,
      [original, copy],
    );

    await migrate(db, { migrationsFolder });

    const joined = await client.query<{ user_id: string; joined_at: Date | null }>(
      `SELECT user_id, joined_at FROM household_member ORDER BY user_id`,
    );
    expect(joined.rows).toEqual([
      { user_id: "avery", joined_at: null },
      { user_id: "blake", joined_at: new Date("2026-10-03T09:00:00Z") },
      { user_id: "casey", joined_at: new Date("2026-10-05T09:00:00Z") },
    ]);
  });
});

describe("the Action log's order migration", () => {
  it("numbers existing entries oldest first, and later ones after them", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsUpTo("0040_user_support_access_used") });
    await client.query(
      `INSERT INTO administrator_action (administrator_email, action, subject, at) VALUES
        ('ada@adulting.example', 'made_owner', 'second', '2026-11-02T09:00:00Z'),
        ('ada@adulting.example', 'made_owner', 'first', '2026-11-01T09:00:00Z'),
        ('ada@adulting.example', 'made_owner', 'third', '2026-11-03T09:00:00Z')`,
    );

    await migrate(db, { migrationsFolder });
    await client.query(
      `INSERT INTO administrator_action (administrator_email, action, subject) VALUES ('ada@adulting.example', 'made_owner', 'fourth')`,
    );

    const entries = await client.query<{ subject: string }>(`SELECT subject FROM administrator_action ORDER BY seq`);
    expect(entries.rows.map((entry) => entry.subject)).toEqual(["first", "second", "third", "fourth"]);
  });
});

describe("the Baseline years migration", () => {
  it("makes each Baseline its full year, figures and Dec 31 snapshots kept, and allows one Baseline per year", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsUpTo("0041_action_log_seq") });
    /** A Household with a Budget, a checking Account and a Baseline starting `startMonth`, with a Dec 31 balance. */
    async function householdWithBaseline(startMonth: string) {
      const household = (await client.query<{ id: string }>(`INSERT INTO household DEFAULT VALUES RETURNING id`)).rows[0]!.id;
      const budget = (await client.query<{ id: string }>(`INSERT INTO budget (household_id) VALUES ($1) RETURNING id`, [household]))
        .rows[0]!.id;
      const collection = (
        await client.query<{ id: string }>(
          `INSERT INTO collection (household_id, budget_id, name) VALUES ($1, $2, 'Personal') RETURNING id`,
          [household, budget],
        )
      ).rows[0]!.id;
      const account = (
        await client.query<{ id: string }>(
          `INSERT INTO account (household_id, collection_id, name, type) VALUES ($1, $2, 'Checking', 'checking') RETURNING id`,
          [household, collection],
        )
      ).rows[0]!.id;
      const baseline = (
        await client.query<{ id: string }>(
          `INSERT INTO baseline (household_id, budget_id, start_month, income_cents, expense_cents) VALUES ($1, $2, $3, 100, 50) RETURNING id`,
          [household, budget, startMonth],
        )
      ).rows[0]!.id;
      await client.query(
        `INSERT INTO balance_snapshot (household_id, account_id, date, amount_cents, baseline_id) VALUES ($1, $2, $3, 4500, $4)`,
        [household, account, `${startMonth.slice(0, 4)}-12-31`, baseline],
      );
      return { household, budget, baseline };
    }
    const partial = await householdWithBaseline("2024-08");
    // A gap before the Budget: its first month is years after the Baseline.
    const gap = await householdWithBaseline("2022-01");
    await client.query(`INSERT INTO budget_month (household_id, budget_id, month) VALUES ($1, $2, '2025-01')`, [gap.household, gap.budget]);

    await migrate(db, { migrationsFolder });

    const baselines = await client.query(`SELECT id, household_id, year, income_cents, expense_cents FROM baseline ORDER BY year`);
    expect(baselines.rows).toEqual([
      { id: gap.baseline, household_id: gap.household, year: "2022", income_cents: 100, expense_cents: 50 },
      { id: partial.baseline, household_id: partial.household, year: "2024", income_cents: 100, expense_cents: 50 },
    ]);
    const snapshots = await client.query(`SELECT baseline_id, date::text AS date, amount_cents FROM balance_snapshot ORDER BY date`);
    expect(snapshots.rows).toEqual([
      { baseline_id: gap.baseline, date: "2022-12-31", amount_cents: 4500 },
      { baseline_id: partial.baseline, date: "2024-12-31", amount_cents: 4500 },
    ]);

    const another = (year: string) =>
      client.query(`INSERT INTO baseline (household_id, budget_id, year, income_cents, expense_cents) VALUES ($1, $2, $3, 0, 0)`, [
        partial.household,
        partial.budget,
        year,
      ]);
    await expect(another("2023")).resolves.toBeDefined();
    await expect(another("2024")).rejects.toThrow(/baseline_household_id_year_unique/);
    await expect(another("2024-01")).rejects.toThrow(/baseline_year_format/);
  });
});
