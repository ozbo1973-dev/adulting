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

/** A copy of the migrations that stops at the last one before Households. */
async function migrationsBeforeHouseholds() {
  const folder = await mkdtemp(join(tmpdir(), "adulting-pre-households-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  await cp(migrationsFolder, folder, { recursive: true });
  const journalFile = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalFile, "utf8")) as { entries: { tag: string }[] };
  const last = journal.entries.findIndex((entry) => entry.tag === LAST_MIGRATION_BEFORE_HOUSEHOLDS);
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
    await migrate(db, { migrationsFolder: await migrationsBeforeHouseholds() });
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

/** Two users' records in the shape before Households: each user with a Vehicle and everything hanging off it. */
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

describe("moving Vehicles and Appointments to the Household", () => {
  it("puts every record in its user's Household with every link intact, and leaves Calendar Events with their user", async () => {
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsBeforeHouseholds() });
    await seedUser(client, "avery");
    await seedUser(client, "blake");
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
    const client = new PGlite();
    onTestFinished(() => client.close());
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: await migrationsBeforeHouseholds() });
    await seedUser(client, "avery");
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
});
