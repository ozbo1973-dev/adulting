"use client";

import { ConfirmByTyping } from "@/components/admin/confirm-by-typing";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/** Removes an Administrator from the Administrators page, confirmed by typing their email. The API refuses to remove the last one. */
export function RemoveAdministrator({ administrator }: { administrator: { id: string; name: string; email: string } }) {
  const { id: administratorId, name, email } = administrator;
  return (
    <ConfirmByTyping
      title={`Remove ${name}`}
      trigger={
        <Button type="button" variant="outline" size="sm" aria-label={`Remove ${name}`}>
          Remove
        </Button>
      }
      expected={email}
      what={`${name}'s email`}
      confirmLabel="Remove Administrator"
      destructive
      act={(typed) => getApiClient().api.v1.admin.administrators[":administratorId"].remove.$post({ param: { administratorId }, json: { email: typed } })}
    >
      <p>
        {name} is no longer an Administrator: they&apos;re signed out at once and can no longer sign in. The Action log keeps what they
        did. This can&apos;t be undone.
      </p>
    </ConfirmByTyping>
  );
}
