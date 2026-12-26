"use client";

import type { Category, Collection, DueDateOnDate } from "@adulting/api";
import { formatCalendarDate } from "@adulting/shared";
import { transactionCreateSchema } from "@adulting/validation";
import { useState } from "react";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";
import { DueDatePaidButton } from "./due-date-paid-button";
import { transactionFields } from "./finance-text";
import { TransactionFields } from "./transaction-list";

type PaidDate = Pick<DueDateOnDate, "date" | "paid" | "linkedTransaction" | "prefill">;

/** `categories` are the active ones. */
type TransactionParts = { collections: Collection[]; categories: Category[] };

type PaidDateOffer = TransactionParts & {
  dueDateId: string;
  title: string;
  paidDate: PaidDate;
  today: string;
};

/** Marking the date paid opens the Transaction it offers; undoing it closes that. */
export function PaidDateActions({ dueDateId, paidDate, ...offer }: PaidDateOffer) {
  const [offering, setOffering] = useState(false);
  const { date, paid, linkedTransaction } = paidDate;
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {paid && linkedTransaction !== null && (
        <span className="text-sm text-muted-foreground">Transaction recorded</span>
      )}
      {/* For an offer skipped, or a date marked paid before Transactions were offered. */}
      {paid && linkedTransaction === null && (
        <Button
          type="button"
          variant="link"
          size="sm"
          aria-label={`Record transaction for ${formatCalendarDate(date)}`}
          onClick={() => setOffering(true)}
        >
          Record transaction
        </Button>
      )}
      <DueDatePaidButton
        dueDateId={dueDateId}
        date={date}
        paid={paid}
        linkedAmountCents={linkedTransaction?.amountCents ?? null}
        onChange={setOffering}
      />
      <PaidDateTransactionDialog
        {...offer}
        dueDateId={dueDateId}
        paidDate={paidDate}
        open={offering && linkedTransaction === null}
        onOpenChange={setOffering}
      />
    </span>
  );
}

/**
 * Closing it any way but saving (Skip, Esc, an outside click) skips the Transaction: nothing is recorded and the date
 * stays paid (ADR 0005).
 */
function PaidDateTransactionDialog({
  dueDateId,
  title,
  paidDate,
  today,
  collections,
  categories,
  open,
  onOpenChange,
}: PaidDateOffer & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const when = formatCalendarDate(paidDate.date);
  const param = { id: dueDateId, date: paidDate.date };
  return (
    <FormDialog
      title={`Record ${title} transaction for ${when}`}
      submitLabel="Save transaction"
      cancelLabel="Skip"
      open={open}
      onOpenChange={onOpenChange}
      save={(form, submit) =>
        submit(transactionCreateSchema, transactionFields(form), (json) =>
          getApiClient().api.v1["due-dates"][":id"].paid[":date"].transaction.$post({ param, json }),
        )
      }
    >
      <p className="text-sm">
        Record the transaction for {title}, due {when}? Check it matches what was paid.
      </p>
      <TransactionFields
        transaction={paidDate.prefill}
        today={today}
        collections={collections}
        categories={categories}
      />
    </FormDialog>
  );
}
