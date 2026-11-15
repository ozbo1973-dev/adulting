"use client";

import { useRouter } from "next/navigation";
import { ConfirmByTyping } from "@/components/admin/confirm-by-typing";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Delete user, on a person of the Household page, confirmed by typing their email. A Partner is just removed. An Owner
 * with no Partners goes with their Household, so the page is left for the Users list. An Owner with Partners is
 * refused by the API, which says why.
 */
export function DeleteUser({
  householdId,
  person,
  soleOwner,
}: {
  householdId: string;
  person: { id: string; name: string; email: string };
  /** Whether they're the Owner and its only person, so their Household and its records go too. */
  soleOwner: boolean;
}) {
  const router = useRouter();
  return (
    <ConfirmByTyping
      title={`Delete ${person.name}`}
      trigger={
        <Button type="button" variant="outline" size="sm" aria-label={`Delete ${person.name}`}>
          Delete user
        </Button>
      }
      expected={person.email}
      what={`${person.name}'s email`}
      confirmLabel="Delete user"
      destructive
      act={(email) =>
        getApiClient().api.v1.admin.households[":id"]["delete-user"].$post({ param: { id: householdId }, json: { userId: person.id, email } })
      }
      onDone={soleOwner ? () => router.replace("/admin/users") : undefined}
    >
      <p>
        {soleOwner
          ? `${person.name}'s account is deleted, along with their Household and all its records.`
          : `${person.name}'s account is deleted. The Household and its records stay.`}{" "}
        They&apos;ll be emailed. This can&apos;t be undone.
      </p>
    </ConfirmByTyping>
  );
}
