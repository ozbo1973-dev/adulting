import { and, eq, inArray } from "drizzle-orm";
import type { PgColumn, PgTable, SelectedFields } from "drizzle-orm/pg-core";
import type { SelectResultFields } from "drizzle-orm/query-builders/select.types";
import type { Writer } from "./writer";

/** A table whose rows each belong to one Household, by its `householdId`. */
type HouseholdTable = PgTable & { id: PgColumn; householdId: PgColumn };

/**
 * The rows, among `ids`, that are the Household's own, by id, each with its `id` and the `columns` asked for. An id
 * that isn't the Household's, or doesn't exist, has no entry; a null or undefined one is skipped, and when none is
 * left nothing is queried.
 */
export async function householdRowsById<Columns extends SelectedFields = Record<never, never>>(
  db: Writer,
  householdId: string,
  table: HouseholdTable,
  ids: readonly (string | null | undefined)[],
  columns?: Columns,
): Promise<Map<string, { id: string } & SelectResultFields<Columns>>> {
  const distinctIds = [...new Set(ids.filter((id) => id != null))];
  if (distinctIds.length === 0) return new Map();
  const rows = (await db
    .select({ ...columns, id: table.id })
    .from(table)
    .where(and(inArray(table.id, distinctIds), eq(table.householdId, householdId)))) as ({ id: string } & SelectResultFields<Columns>)[];
  return new Map(rows.map((row) => [row.id, row]));
}
