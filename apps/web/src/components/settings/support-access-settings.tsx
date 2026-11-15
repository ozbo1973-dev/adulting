"use client";

import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Settings' Support Access section: the user's switch for letting an Administrator use Adulting as them, for 24
 * hours or until they switch it off. `endsAt` is null while it's off.
 */
export function SupportAccessSettings({ endsAt, timeZone }: { endsAt: Date | null; timeZone: string | null }) {
  const { run, error, pending } = useApiAction();
  const supportAccess = () => getApiClient().api.v1["support-access"];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        Lets an Administrator of Adulting use it as you, to help with a problem, for 24 hours. They can&apos;t change how
        you sign in or who is in your Household.
      </p>
      {endsAt ? (
        <>
          <p className="text-sm">
            Support Access is <strong>on</strong> until {endsAtFormat(timeZone).format(endsAt)}.
          </p>
          <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => run(() => supportAccess().$delete())}>
            Switch off Support Access
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm">Support Access is off.</p>
          <Button type="button" variant="outline" className="self-start" disabled={pending} onClick={() => run(() => supportAccess().$post())}>
            Switch on for 24 hours
          </Button>
        </>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}

function endsAtFormat(timeZone: string | null) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZoneName: "short", timeZone: timeZone ?? undefined });
}
