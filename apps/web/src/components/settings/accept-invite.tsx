"use client";

import type { JoinWarning } from "@adulting/api";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

const warnings: Record<Exclude<JoinWarning, null>, string> = {
  delete_records:
    "Joining deletes your own Household and everything in it: its finances, vehicles, appointments, due dates and past reminders. Appointments added to your calendars are removed from them too. This can't be undone.",
  leave_household: "Joining means leaving the Household you're in now. You won't keep a copy of its records.",
};

/** Joins the Household an invite is for, after any warning about what the invitee loses. */
export function AcceptInvite({ token, ownerName, warning }: { token: string; ownerName: string; warning: JoinWarning }) {
  const { run, error, pending } = useApiAction();

  async function accept() {
    await run(
      () => getApiClient().api.v1.household.invites.accept.$post({ json: { token, confirmed: warning !== null } }),
      { navigateTo: () => "/" },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Join {ownerName}&apos;s Household</h2>
      {warning && <FormMessage tone="error">{warnings[warning]}</FormMessage>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="button" disabled={pending} onClick={accept}>
        {pending ? "Joining…" : warning ? "I understand, join" : "Join Household"}
      </Button>
    </div>
  );
}
