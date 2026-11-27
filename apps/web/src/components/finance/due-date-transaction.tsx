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

/** One date of a Due Date, as far as its paid mark and its Transaction go. */
type PaidDate = Pick<DueDateOnDate, "date" | "paid" | "linkedTransaction" | "prefill">;

/** The Accounts and active Categories a Transaction can be recorded with. */
type TransactionParts = { collections: Collection[]; categories: Category[] };

/** One date of a Due Date, with what its offered Transaction is prefilled and recorded with. */
type PaidDateOffer = TransactionParts & {
  /** Keeps the offered Transaction's labels to its own fields. */
  idPrefix: string;
  dueDateId: string;
  title: string;
  paidDate: PaidDate;
  today: string;
};

/**
 * A date's controls: that its Transaction is recorded, or once it's paid without one a button to record it, and its
 * paid button. Marking it paid, or that button, opens the Transaction it offers in a dialog; undoing it closes that.
 */
export function PaidDateActions({ dueDateId, paidDate, ...offer }: PaidDateOffer) {
  const [offering, setOffering] = useState(false);
  const { date, paid, linkedTransaction } = paidDate;
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {paid && linkedTransaction !== null && <span className="text-sm text-muted-foreground">Transaction recorded</span>}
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
 * The Transaction a paid date offers, prefilled from its Due Date, every field editable. Saving records it, linked to
 * the date. Closing it any other way (Skip, Esc, an outside click) skips it: nothing is recorded and the date stays
 * paid (ADR 0005).
 */
function PaidDateTransactionDialog({
  idPrefix,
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
        idPrefix={idPrefix}
        transaction={paidDate.prefill}
        today={today}
        collections={collections}
        categories={categories}
      />
    </FormDialog>
  );
}
