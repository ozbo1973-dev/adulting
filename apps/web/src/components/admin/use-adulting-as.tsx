"use client";

import { useRouter } from "next/navigation";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Starts a Support Access session as a user whose Support Access is on, then opens their dashboard. For the Users list
 * and a Household page; the API refuses it when their Support Access is off.
 */
export function UseAdultingAs({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const { run, error, pending } = useApiAction();

  async function start() {
    const started = await run(() =>
      getApiClient().api.v1.admin.users[":userId"]["support-access-session"].$post({ param: { userId } }),
    );
    // The response swapped the session cookie, so the dashboard renders as the user.
    if (started) router.replace("/");
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={start} aria-label={`Use Adulting as ${name}`}>
        Use Adulting as them
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
