"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** What the API's error bodies can carry: Zod issues (400) or an explanation (409). */
type ErrorBody = { message?: string; issues?: { message: string }[] };

/**
 * Runs one API call at a time and turns a failed response into a message to show. On success the page
 * is refreshed, so the server-rendered Budget shows the change.
 */
export function useApiAction() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function run(call: () => Promise<Response>) {
    setPending(true);
    setError(undefined);
    const res = await call().catch(() => undefined);
    setPending(false);
    if (res?.ok) {
      router.refresh();
      return true;
    }
    setError(await messageFor(res));
    return false;
  }

  return { run, error, setError, pending };
}

async function messageFor(res: Response | undefined) {
  if (res?.status === 404) return "That no longer exists. Refresh the page and try again.";
  const body = (await res?.json().catch(() => undefined)) as ErrorBody | undefined;
  return body?.message ?? body?.issues?.[0]?.message ?? "Couldn't save your change. Try again.";
}
