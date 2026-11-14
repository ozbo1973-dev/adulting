import { schema } from "@adulting/database";
import { eq, inArray, is, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable, type PgColumn } from "drizzle-orm/pg-core";

/** Every table in the schema. */
export const allTables = (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable));

export function foreignKeysOf(table: PgTable) {
  return getTableConfig(table).foreignKeys.map((fk) => fk.reference());
}

/** Each column of the table's foreign keys, with the column and table it references. */
export function columnPairsOf(table: PgTable) {
  return foreignKeysOf(table).flatMap(({ columns, foreignColumns, foreignTable }) =>
    columns.map((column, index) => ({ column, foreign: foreignColumns[index]!, foreignTable })),
  );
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

/** The record tables, which hold the Household's id themselves. */
const tablesWithHouseholdId = recordTables.map(({ table }) => table);

/** Tables owned through one that has the Household's id, as a Due Date's paid dates are. */
const ownedTables = allTables.filter(
  (table) =>
    !NOT_RECORDS.includes(table) &&
    !tablesWithHouseholdId.includes(table) &&
    foreignKeysOf(table).some((fk) => tablesWithHouseholdId.includes(fk.foreignTable)),
);

/**
 * The tables a copy of a Household covers: its records and the tables owned through them. Only records are copied: the
 * copy's only person is the leaver, and Reminders and their sends stay with the original.
 */
export const copiedTables: readonly PgTable[] = [...tablesWithHouseholdId, ...ownedTables];

/** Which of a copied table's rows are the Household's: by its own `household_id`, or through the record that owns it. */
export function householdRowsOf(table: PgTable, householdId: string): SQL {
  const householdColumn = householdColumnOf(table);
  if (householdColumn) return eq(householdColumn, householdId);
  // Owned through its required reference to a table with the Household's id.
  const owner = columnPairsOf(table).find(({ column, foreign, foreignTable }) => tablesWithHouseholdId.includes(foreignTable) && foreign.name === "id" && column.notNull);
  if (!owner) throw new Error(`${getTableConfig(table).name} isn't a table a Household's copy covers`);
  const ownerHousehold = householdColumnOf(owner.foreignTable)!;
  return inArray(owner.column, idsInHousehold(owner.foreign, ownerHousehold, householdId));
}

/** The ids of a table's rows in a Household, as a subquery. */
export function idsInHousehold(id: PgColumn, householdColumn: PgColumn, householdId: string) {
  return sql`(select ${id} from ${id.table} where ${householdColumn} = ${householdId})`;
}
