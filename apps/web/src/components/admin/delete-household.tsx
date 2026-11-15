"use client";

import { useRouter } from "next/navigation";
import { ConfirmByTyping } from "@/components/admin/confirm-by-typing";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Delete Household, on the Household page, confirmed by typing its name. It goes with every record in it and everyone
 * in it, so the page is left for the Users list.
 */
export function DeleteHousehold({ household, people }: { household: { id: string; name: string }; people: number }) {
  const router = useRouter();

  return (
    <ConfirmByTyping
      title={`Delete ${household.name}`}
      trigger={
        <Button type="button" variant="destructive">
          Delete Household
        </Button>
      }
      expected={household.name}
      what="the Household's name"
      confirmLabel="Delete Household"
      destructive
      act={(name) =>
        getApiClient().api.v1.admin.households[":id"].delete.$post({
          param: { id: household.id },
          json: { name },
        })
      }
      onDone={() => router.replace("/admin/users")}
    >
      <p>
        The Household is deleted with all its records, and so {people === 1 ? "is the account of the 1 person" : `are the accounts of all ${people} people`} in
        it. They&apos;ll be emailed. This can&apos;t be undone.
      </p>
    </ConfirmByTyping>
  );
}
