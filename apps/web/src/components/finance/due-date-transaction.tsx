"use client";

import type { Category, Collection, DueDateOnDate } from "@adulting/api";
import { formatCalendarDate } from "@adulting/shared";
import { transactionCreateSchema } from "@adulting/validation";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";
import { DueDatePaidButton } from "./due-date-paid-button";
import { TransactionFields, transactionFields } from "./transaction-list";

/** One date of a Due Date, as far as its paid mark and its Transaction go. */
type PaidDate = Pick<DueDateOnDate, "date" | "paid" | "transactionId" | "transactionAmountCents" | "prefill">;

/** The Accounts and active Categories a Transaction can be recorded with. */
type TransactionParts = { collections: Collection[]; categories: Category[] };

/**
 * A date's controls: that its Transaction is recorded, or once it's paid without one a button to record it, and its
 * paid button. Marking it paid opens the offered Transaction (`setOffering`), and undoing that closes it.
 */
export function PaidDateActions({
  dueDateId,
  paidDate,
  offering,
  setOffering,
}: {
  dueDateId: string;
  paidDate: PaidDate;
  offering: boolean;
  setOffering: (offering: boolean) => void;
}) {
  const { date, paid, transactionId, transactionAmountCents } = paidDate;
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {paid && transactionId !== null && <span className="text-sm text-muted-foreground">Transaction recorded</span>}
      {/* For an offer skipped, or a date marked paid before Transactions were offered. */}
      {paid && transactionId === null && !offering && (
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
        transactionAmountCents={transactionAmountCents}
        onChange={setOffering}
      />
    </span>
  );
}

/**
 * The Transaction a paid date offers, prefilled from its Due Date, every field editable. Saving records it, linked to
 * the date; skipping records nothing and leaves the date paid. Either closes it (`onClose`).
 */
export function PaidDateTransactionForm({
  idPrefix,
  dueDateId,
  title,
  paidDate,
  today,
  collections,
  categories,
  onClose,
}: TransactionParts & {
  idPrefix: string;
  dueDateId: string;
  title: string;
  paidDate: PaidDate;
  today: string;
  onClose: () => void;
}) {
  const { submit, error, pending } = useApiAction();
  const when = formatCalendarDate(paidDate.date);
  const param = { id: dueDateId, date: paidDate.date };

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await submit(transactionCreateSchema, transactionFields(event.currentTarget), (json) =>
      getApiClient().api.v1["due-dates"][":id"].paid[":date"].transaction.$post({ param, json }),
    );
    if (saved) onClose();
  }

  return (
    <form
      onSubmit={onSubmit}
      aria-label={`Record ${title} transaction for ${when}`}
      className="flex flex-col gap-3 rounded-md border border-dashed p-3"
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
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          Save transaction
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Skip
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
  );
}
