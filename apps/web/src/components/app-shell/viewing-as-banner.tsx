"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";

/**
 * Shown on every page while an Administrator is using Adulting as `name` with their Support Access. End returns the
 * Administrator to their own session and the admin area.
 */
export function ViewingAsBanner({ name }: { name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function end() {
    setPending(true);
    // Even when the session has already ended (Support Access expired or switched off), the admin area is where to go.
    await getApiClient()
      .api.v1["support-access-session"].$delete()
      .catch(() => undefined);
    router.replace("/admin");
    router.refresh();
  }

  return (
    <div
      role="status"
      className="bg-warning text-warning-foreground flex items-center justify-center gap-2 px-3 py-1.5 text-sm"
    >
      <span>Viewing as {name}</span>
      <span aria-hidden="true">·</span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="text-warning-foreground h-auto p-0 underline"
        disabled={pending}
        onClick={end}
      >
        End
      </Button>
    </div>
  );
}
