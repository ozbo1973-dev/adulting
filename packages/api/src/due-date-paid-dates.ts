import { schema } from "@adulting/database";
import { desc, eq, inArray } from "drizzle-orm";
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

/** The Transactions recorded for a Due Date's paid dates, and where it was last paid from. */
export type LinkedTransactions = {
  /** The id of each paid date's linked Transaction, by date; a date with none isn't in it. */
  transactionIds: ReadonlyMap<string, string>;
  /** The cash Account of its latest linked Transaction (by date, then the last recorded); null with none. */
  paidFromAccountId: string | null;
};

/** Each of the Due Dates `rows`, with the Transactions linked to its paid dates. */
export async function withLinkedTransactions<T extends { id: string }>(
  db: Writer,
  rows: readonly T[],
): Promise<(T & LinkedTransactions)[]> {
  const linked = new Map<string, { transactionIds: Map<string, string>; paidFromAccountId: string | null }>(
    rows.map((row) => [row.id, { transactionIds: new Map(), paidFromAccountId: null }]),
  );
  if (rows.length > 0) {
    const linkRows = await db
      .select({
        dueDateId: schema.dueDatePaidDate.dueDateId,
        date: schema.dueDatePaidDate.date,
        transactionId: schema.transaction.id,
        accountId: schema.transaction.accountId,
      })
      .from(schema.dueDatePaidDate)
      .innerJoin(schema.transaction, eq(schema.transaction.id, schema.dueDatePaidDate.transactionId))
      .where(inArray(schema.dueDatePaidDate.dueDateId, [...linked.keys()]))
      // Latest first, so each Due Date's first row is where it was last paid from.
      .orderBy(desc(schema.transaction.date), desc(schema.transaction.seq));
    for (const { dueDateId, date, transactionId, accountId } of linkRows) {
      const links = linked.get(dueDateId);
      if (!links) continue;
      links.transactionIds.set(date, transactionId);
      links.paidFromAccountId ??= accountId;
    }
  }
  return rows.map((row) => ({ ...row, ...linked.get(row.id)! }));
}
