"use client";

import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/** The API refuses it when the user's Support Access is off. */
export function UseAdultingAs({ userId, name }: { userId: string; name: string }) {
  const { run, error, pending } = useApiAction();

  async function start() {
    await run(
      () => getApiClient().api.v1.admin.users[":userId"]["support-access-session"].$post({ param: { userId } }),
      // The response swapped the session cookie, so the dashboard renders as the user.
      { navigateTo: () => "/" },
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={start}
        aria-label={`Use Adulting as ${name}`}
      >
        Use Adulting as them
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
