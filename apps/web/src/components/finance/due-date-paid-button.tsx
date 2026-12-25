"use client";

import { formatCalendarDate, formatCents } from "@adulting/shared";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { useConfirm } from "@/components/forms/use-confirm";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Marks one date of a Due Date paid, or undoes that once it is, then tells `onChange` which it did, so marking it can
 * offer its Transaction. It records none itself. Undoing a date with a linked Transaction (its amount
 * `linkedAmountCents`) deletes that too, so it asks first, naming it; one without asks nothing. Its accessible name
 * names the date, e.g. "Mark Oct 22, 2026 paid", as a Due Date's dates can be listed together.
 */
export function DueDatePaidButton({
  dueDateId,
  date,
  paid,
  linkedAmountCents,
  onChange,
}: {
  dueDateId: string;
  date: string;
  paid: boolean;
  linkedAmountCents: number | null;
  onChange?: (paid: boolean) => void;
}) {
  const { run, error, pending } = useApiAction();
  const { ask, dialog } = useConfirm();
  const when = formatCalendarDate(date);
  const param = { id: dueDateId, date };

  async function toggle() {
    if (
      paid &&
      linkedAmountCents !== null &&
      !(await ask({
        title: "Undo paid?",
        message: `Undo ${when} paid? This also deletes the ${formatCents(linkedAmountCents)} transaction recorded for it.`,
        confirmLabel: "Undo paid",
        destructive: true,
      }))
    ) {
      return;
    }
    const changed = await run(() =>
      paid
        ? getApiClient().api.v1["due-dates"][":id"].paid[":date"].$delete({ param })
        : getApiClient().api.v1["due-dates"][":id"].paid[":date"].$put({ param }),
    );
    // The response's `transactionDeleted` goes unread: `run` refreshes the page, which shows the Budget without it.
    if (changed) onChange?.(!paid);
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      {dialog}
      <Button
        type="button"
        variant={paid ? "ghost" : "outline"}
        size="sm"
        disabled={pending}
        aria-label={paid ? `Undo ${when} paid` : `Mark ${when} paid`}
        onClick={() => void toggle()}
      >
        {paid ? "Paid · Undo" : "Mark paid"}
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </span>
  );
}
