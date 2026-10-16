"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { getApiClient } from "@/lib/api-client";
import { browserTimeZone } from "@/lib/time-zone";

/**
 * A new user's time zone starts as their browser's. Rendered on the pages a sign-up lands on, it saves
 * the browser's time zone once, while the user has none, whichever way they signed up.
 */
export function DefaultTimeZone({ timeZone }: { timeZone: string | null }) {
  const router = useRouter();

  useEffect(() => {
    if (timeZone !== null) return;
    async function save() {
      const res = await getApiClient().api.v1.preferences.$patch({ json: { timeZone: browserTimeZone() } });
      if (res.ok) router.refresh();
    }
    void save();
  }, [timeZone, router]);

  return null;
}
