"use client";

import { formatCalendarDate } from "@adulting/shared";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Marks one date of a Due Date paid, or undoes that once it is. It never records a Transaction. Its accessible name
 * names the date, e.g. "Mark Oct 22, 2026 paid", as a Due Date's dates can be listed together.
 */
export function DueDatePaidButton({ dueDateId, date, paid }: { dueDateId: string; date: string; paid: boolean }) {
  const { run, error, pending } = useApiAction();
  const when = formatCalendarDate(date);
  const param = { id: dueDateId, date };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant={paid ? "ghost" : "outline"}
        size="sm"
        disabled={pending}
        aria-label={paid ? `Undo ${when} paid` : `Mark ${when} paid`}
        onClick={() =>
          run(() =>
            paid
              ? getApiClient().api.v1["due-dates"][":id"].paid[":date"].$delete({ param })
              : getApiClient().api.v1["due-dates"][":id"].paid[":date"].$put({ param }),
          )
        }
      >
        {paid ? "Paid · Undo" : "Mark paid"}
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </span>
  );
}
