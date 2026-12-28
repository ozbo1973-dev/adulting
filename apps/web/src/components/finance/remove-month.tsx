"use client";

import { formatMonth, monthHasTransactionsReason } from "@adulting/shared";
import { useId, useState } from "react";
import { ConfirmContent } from "@/components/forms/confirm-content";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { getApiClient } from "@/lib/api-client";

/**
 * Removes the whole month, whichever Collection is viewed, then goes to the Budget page, which picks another month or
 * shows setup. While `transactionCount` of the Household's Transactions are dated in the month, it's disabled and says
 * why. That's only a hint: the API still refuses such a month, and the dialog shows why.
 */
export function RemoveMonth({ month, transactionCount }: { month: string; transactionCount: number }) {
  const [open, setOpen] = useState(false);
  const reasonId = useId();
  const { run, error, setError, pending } = useApiAction();
  const title = `Remove ${formatMonth(month)}`;

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setError(undefined);
  }

  async function remove() {
    await run(() => getApiClient().api.v1["budget-months"][":month"].$delete({ param: { month } }), {
      navigateTo: () => "/finance/budget",
    });
  }

  if (transactionCount > 0)
    return (
      <div className="flex max-w-xs flex-col items-end gap-1 text-right">
        <Button type="button" variant="outline" size="sm" disabled aria-describedby={reasonId}>
          Remove month
        </Button>
        <p id={reasonId} className="text-xs text-muted-foreground">
          {monthHasTransactionsReason(transactionCount)}
        </p>
      </div>
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Remove month
        </Button>
      </DialogTrigger>
      <ConfirmContent
        title={title}
        confirmLabel="Remove month"
        destructive
        error={error}
        pending={pending}
        onConfirm={() => void remove()}
      >
        {`${formatMonth(month)}'s planned amounts will be deleted, for every collection. No transactions are affected.\nSome categories may become deletable again.`}
      </ConfirmContent>
    </Dialog>
  );
}
