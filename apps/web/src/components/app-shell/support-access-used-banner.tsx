"use client";

import { XIcon } from "lucide-react";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Tells the user an Administrator started using Adulting as them with their Support Access, until they dismiss it.
 * Not a Reminder. `at` is when the session started, which dismissing names, so a later session's banner stays.
 */
export function SupportAccessUsedBanner({ administratorName, at, when }: { administratorName: string; at: string; when: string }) {
  const { run, pending } = useApiAction();

  return (
    <div role="status" className="bg-muted flex items-center justify-center gap-2 px-3 py-1.5 text-sm">
      <span>
        {administratorName}, an Administrator, used your Support Access at {when}.
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label="Dismiss"
        disabled={pending}
        onClick={() => run(() => getApiClient().api.v1["support-access-notice"].dismiss.$post({ json: { at } }))}
      >
        <XIcon />
      </Button>
    </div>
  );
}
