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
