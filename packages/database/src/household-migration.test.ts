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
