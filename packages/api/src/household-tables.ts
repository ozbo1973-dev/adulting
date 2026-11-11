import { schema } from "@adulting/database";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable, type PgColumn } from "drizzle-orm/pg-core";

/** Every table in the schema. */
export const allTables = (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable));

export function foreignKeysOf(table: PgTable) {
  return getTableConfig(table).foreignKeys.map((fk) => fk.reference());
}

/** The table's `household_id` column, if it has one referencing the Household. */
export function householdColumnOf(table: PgTable): PgColumn | undefined {
  const column = getTableConfig(table).columns.find(({ name }) => name === "household_id");
  return column && foreignKeysOf(table).some((fk) => fk.foreignTable === schema.household) ? column : undefined;
}

/**
 * Tables with a Household's id whose rows aren't records of its own: its people, its invites, and the Reminders it
 * has sent and their sends. Every other table with its id holds records, so a new one counts unlisted; the test
 * beside this lists them all, so that adding one is a choice.
 */
export const NOT_RECORDS: readonly PgTable[] = [schema.householdMember, schema.householdInvite, schema.reminder, schema.reminderDelivery];

/** Every table holding a Household's records directly, by its `household_id` column. */
export const recordTables = allTables.flatMap((table) => {
  const column = householdColumnOf(table);
  return column && !NOT_RECORDS.includes(table) ? [{ table, column }] : [];
});
