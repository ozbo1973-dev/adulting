import { schema, type Database } from "@adulting/database";
import { addMonths } from "@adulting/shared";
import { and, eq } from "drizzle-orm";

/** The first and last-plus-one days of `month` ("YYYY-MM"), as calendar dates. */
export function monthRange(month: string) {
  return { from: `${month}-01`, until: `${addMonths(month, 1)}-01` };
}

/** `text` as a LIKE pattern matching itself anywhere: its wildcards and escapes are taken literally. */
export function containing(text: string) {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** As a subquery, for `inArray`. */
export function collectionAccountIds(db: Database, householdId: string, collectionId: string) {
  return db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.collectionId, collectionId), eq(schema.account.householdId, householdId)));
}
