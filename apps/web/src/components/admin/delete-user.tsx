"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ConfirmByTyping } from "@/components/admin/confirm-by-typing";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";

type Person = { id: string; name: string; email: string };

/**
 * Delete user, on a person of the Household page, confirmed by typing their email. A Partner is just removed. An Owner
 * with Partners hands the Household to the Partner chosen here, the one who joined first unless another is picked.
 * An Owner with no Partners goes with their Household, so the page is left for the Users list.
 */
export function DeleteUser({
  householdId,
  person,
  partners,
}: {
  householdId: string;
  person: Person;
  /** For the Owner, the Household's Partners, who joined first first; undefined for a Partner. */
  partners?: Person[];
}) {
  const router = useRouter();
  const selectId = useId();
  const [newOwnerId, setNewOwnerId] = useState(partners?.[0]?.id);
  const soleOwner = partners?.length === 0;
  const handingOver = partners !== undefined && partners.length > 0;
  const newOwner = partners?.find((partner) => partner.id === newOwnerId);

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
        getApiClient().api.v1.admin.households[":id"]["delete-user"].$post({
          param: { id: householdId },
          json: { userId: person.id, email, ...(handingOver ? { newOwnerId } : {}) },
        })
      }
      onDone={soleOwner ? () => router.replace("/admin/users") : undefined}
    >
      <div className="flex flex-col gap-3">
        <p>
          {soleOwner
            ? `${person.name}'s account is deleted, along with their Household and all its records.`
            : handingOver
              ? `${person.name}'s account is deleted, and ${newOwner?.name ?? "the Partner chosen"} becomes the Household's Owner. The Household and its records stay.`
              : `${person.name}'s account is deleted. The Household and its records stay.`}{" "}
          They&apos;ll be emailed. This can&apos;t be undone.
        </p>
        {handingOver && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={selectId} className="text-foreground">
              New Owner
            </Label>
            <NativeSelect id={selectId} value={newOwnerId} onChange={(event) => setNewOwnerId(event.target.value)}>
              {partners.map((partner) => (
                <option key={partner.id} value={partner.id}>
                  {partner.name} ({partner.email})
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
    </ConfirmByTyping>
  );
}
