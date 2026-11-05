import { schema } from "@adulting/database";
import { inArray } from "drizzle-orm";
import type { Writer } from "./writer";

/** The dates marked paid of each of the Due Dates `ids`, by id; one with none has an empty list. */
export async function paidDatesOf(db: Writer, ids: readonly string[]): Promise<Map<string, string[]>> {
  const paid = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return paid;
  const rows = await db
    .select({ dueDateId: schema.dueDatePaidDate.dueDateId, date: schema.dueDatePaidDate.date })
    .from(schema.dueDatePaidDate)
    .where(inArray(schema.dueDatePaidDate.dueDateId, [...ids]));
  for (const { dueDateId, date } of rows) paid.get(dueDateId)?.push(date);
  return paid;
}
