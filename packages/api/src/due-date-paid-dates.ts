import { schema } from "@adulting/database";
import { inArray } from "drizzle-orm";
import type { Writer } from "./writer";

/** Each of the Due Dates `rows`, with the dates marked paid of it; one with none has an empty list. */
export async function withPaidDates<T extends { id: string }>(
  db: Writer,
  rows: readonly T[],
): Promise<(T & { paidDates: string[] })[]> {
  const paid = new Map<string, string[]>(rows.map((row) => [row.id, []]));
  if (rows.length > 0) {
    const paidRows = await db
      .select({ dueDateId: schema.dueDatePaidDate.dueDateId, date: schema.dueDatePaidDate.date })
      .from(schema.dueDatePaidDate)
      .where(inArray(schema.dueDatePaidDate.dueDateId, [...paid.keys()]));
    for (const { dueDateId, date } of paidRows) paid.get(dueDateId)?.push(date);
  }
  return rows.map((row) => ({ ...row, paidDates: paid.get(row.id) ?? [] }));
}
