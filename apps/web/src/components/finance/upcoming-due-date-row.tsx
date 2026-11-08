"use client";

import type { Category, Collection, UpcomingDueDate } from "@adulting/api";
import { formatCalendarDate, formatCents } from "@adulting/shared";
import { useState } from "react";
import { DueStatusBadge } from "@/components/due-status/due-status-badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { PaidDateActions, PaidDateTransactionForm } from "./due-date-transaction";

/** The upcoming due dates table's column count, which the Transaction a date offers spans. */
const UPCOMING_COLUMNS = 5;

/**
 * One upcoming date of a Due Date, with its controls, and below it the Transaction it offers once marked paid. The
 * Categories are the active ones it can be recorded under.
 */
export function UpcomingDueDateRow({
  occurrence,
  today,
  collections,
  categories,
}: {
  occurrence: UpcomingDueDate;
  today: string;
  collections: Collection[];
  categories: Category[];
}) {
  const [offering, setOffering] = useState(false);
  return (
    <>
      <TableRow>
        <TableCell className="font-medium">
          <span className="flex flex-wrap items-center gap-2">
            {occurrence.title}
            {occurrence.status !== null && <DueStatusBadge status={occurrence.status} />}
          </span>
        </TableCell>
        <TableCell className="text-muted-foreground">{occurrence.account?.name}</TableCell>
        <TableCell className="text-muted-foreground">{formatCalendarDate(occurrence.date)}</TableCell>
        <TableCell className="text-right tabular-nums">
          {occurrence.amountCents !== null && formatCents(occurrence.amountCents)}
        </TableCell>
        <TableCell className="text-right">
          <PaidDateActions
            dueDateId={occurrence.dueDateId}
            paidDate={occurrence}
            offering={offering}
            setOffering={setOffering}
          />
        </TableCell>
      </TableRow>
      {offering && occurrence.transactionId === null && (
        <TableRow>
          <TableCell colSpan={UPCOMING_COLUMNS} className="whitespace-normal">
            <PaidDateTransactionForm
              idPrefix={`upcoming-${occurrence.dueDateId}-${occurrence.date}-transaction`}
              dueDateId={occurrence.dueDateId}
              title={occurrence.title}
              paidDate={occurrence}
              today={today}
              collections={collections}
              categories={categories}
              onClose={() => setOffering(false)}
            />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
