"use client";

import { ConfirmByTyping } from "@/components/admin/confirm-by-typing";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/** Make Owner, on a Partner of the Household page: for an Owner who is gone, confirmed by typing the Partner's email. */
export function MakeOwner({
  householdId,
  partner,
  ownerName,
}: {
  householdId: string;
  partner: { id: string; name: string; email: string };
  ownerName: string | null;
}) {
  return (
    <ConfirmByTyping
      title={`Make ${partner.name} the Owner`}
      trigger={
        <Button type="button" variant="outline" size="sm" aria-label={`Make ${partner.name} the Owner`}>
          Make Owner
        </Button>
      }
      expected={partner.email}
      what={`${partner.name}'s email`}
      confirmLabel="Make Owner"
      act={(email) =>
        getApiClient().api.v1.admin.households[":id"]["make-owner"].$post({ param: { id: householdId }, json: { userId: partner.id, email } })
      }
    >
      <p>
        {partner.name} becomes the Household&apos;s Owner{ownerName ? `, and ${ownerName} stays in it as a Partner` : ""}. Its records,
        invites and Reminders are unchanged. They&apos;ll both be emailed. Nobody is asked first.
      </p>
    </ConfirmByTyping>
  );
}
