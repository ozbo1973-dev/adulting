import { schema } from "@adulting/database";
import { eq, inArray, is, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable, type PgColumn } from "drizzle-orm/pg-core";

export const allTables = (Object.values(schema) as unknown[]).filter((value): value is PgTable => is(value, PgTable));

export function foreignKeysOf(table: PgTable) {
  return getTableConfig(table).foreignKeys.map((fk) => fk.reference());
}

export function columnPairsOf(table: PgTable) {
  return foreignKeysOf(table).flatMap(({ columns, foreignColumns, foreignTable }) =>
    columns.map((column, index) => ({ column, foreign: foreignColumns[index]!, foreignTable })),
  );
}

export function householdColumnOf(table: PgTable): PgColumn | undefined {
  const column = getTableConfig(table).columns.find(({ name }) => name === "household_id");
  return column && foreignKeysOf(table).some((fk) => fk.foreignTable === schema.household) ? column : undefined;
}

/**
 * Tables with a Household's id whose rows aren't records of its own: its people, its invites, the Reminders it
 * has sent and their sends, and the Feedback its people have sent. Every other table with its id holds records, so
 * a new one counts unlisted; the test beside this lists them all, so that adding one is a choice.
 */
export const NOT_RECORDS: readonly PgTable[] = [
  schema.householdMember,
  schema.householdInvite,
  schema.reminder,
  schema.reminderDelivery,
  schema.feedback,
];

export const recordTables = allTables.flatMap((table) => {
  const column = householdColumnOf(table);
  return column && !NOT_RECORDS.includes(table) ? [{ table, column }] : [];
});

const tablesWithHouseholdId = recordTables.map(({ table }) => table);

/** Owned through a record, as a Due Date's paid dates are. */
const ownedTables = allTables.filter(
  (table) =>
    !NOT_RECORDS.includes(table) &&
    !tablesWithHouseholdId.includes(table) &&
    foreignKeysOf(table).some((fk) => tablesWithHouseholdId.includes(fk.foreignTable)),
);

/**
 * Only records are copied: the copy's only person is the leaver, and Reminders and their sends stay with the
 * original.
 */
export const copiedTables: readonly PgTable[] = [...tablesWithHouseholdId, ...ownedTables];

export function householdRowsOf(table: PgTable, householdId: string): SQL {
  const householdColumn = householdColumnOf(table);
  if (householdColumn) return eq(householdColumn, householdId);
  const owner = columnPairsOf(table).find(
    ({ column, foreign, foreignTable }) =>
      tablesWithHouseholdId.includes(foreignTable) && foreign.name === "id" && column.notNull,
  );
  if (!owner) throw new Error(`${getTableConfig(table).name} isn't a table a Household's copy covers`);
  const ownerHousehold = householdColumnOf(owner.foreignTable)!;
  return inArray(owner.column, idsInHousehold(owner.foreign, ownerHousehold, householdId));
}

export function idsInHousehold(id: PgColumn, householdColumn: PgColumn, householdId: string) {
  return sql`(select ${id} from ${id.table} where ${householdColumn} = ${householdId})`;
}
