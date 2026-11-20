"use client";

import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/** Removes an Administrator from the Administrators page. The API refuses to remove the last one. */
export function RemoveAdministrator({ administratorId, name }: { administratorId: string; name: string }) {
  const { run, error, pending } = useApiAction();

  function remove() {
    if (!confirm(`Remove ${name}? They'll be signed out at once and can no longer sign in.`)) return;
    void run(() => getApiClient().api.v1.admin.administrators[":administratorId"].$delete({ param: { administratorId } }));
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={remove} aria-label={`Remove ${name}`}>
        Remove
      </Button>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
