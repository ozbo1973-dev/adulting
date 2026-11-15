"use client";

import { formatInstantIn, SUPPORT_ACCESS_HOURS } from "@adulting/shared";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Settings' Support Access section: the user's switch for letting an Administrator use Adulting as them, for
 * `SUPPORT_ACCESS_HOURS` or until they switch it off. `endsAt` is null while it's off; it's shown in `timeZone`, or UTC.
 */
export function SupportAccessSettings({ endsAt, timeZone }: { endsAt: Date | null; timeZone: string | null }) {
  const { run, error, pending } = useApiAction();
  const supportAccess = () => getApiClient().api.v1["support-access"];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        Lets an Administrator of Adulting use it as you, to help with a problem, for {SUPPORT_ACCESS_HOURS} hours. They
        can&apos;t change how you sign in or who is in your Household.
      </p>
      {endsAt ? (
        <>
          <p className="text-sm">
            Support Access is <strong>on</strong> until {formatInstantIn(endsAt, timeZone)}.
          </p>
          <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => run(() => supportAccess().$delete())}>
            Switch off Support Access
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm">Support Access is off.</p>
          <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => run(() => supportAccess().$post())}>
            Switch on for {SUPPORT_ACCESS_HOURS} hours
          </Button>
        </>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}

