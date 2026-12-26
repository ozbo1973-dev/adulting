"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePendingNavigation, type Navigation } from "./use-pending-navigation";

/** What the API's error bodies can carry: Zod issues (400) or an explanation (409). */
type ErrorBody = { message?: string; issues?: { message: string }[] };

/** A contract from `@adulting/validation`, as far as checking a form's input goes. */
export type Contract<T> = {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly { message: string }[] } };
};

/**
 * Runs one API call at a time. On success the page is refreshed, so the server-rendered page shows the change. A
 * success that leads to another page is given as `navigateTo`, not navigated to by the caller, so the form stays
 * pending until then.
 */
export function useApiAction() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const { run: runPending, pending } = usePendingNavigation();
  const [saved, setSaved] = useState(false);

  /** Resolves without waiting for the navigation. For deletes and toggles; forms use `submit`. */
  async function run(call: () => Promise<Response>, navigation?: Navigation<void>) {
    setError(undefined);
    setSaved(false);
    const { outcome, navigated } = await runPending<void>(async () => {
      const res = await call().catch(() => undefined);
      return res?.ok ? { data: undefined } : { error: await messageFor(res) };
    }, navigation);
    if (outcome.error !== undefined) {
      setError(outcome.error);
      return false;
    }
    setSaved(true);
    // A navigation refreshes as part of its own transition.
    if (!navigated) router.refresh();
    return true;
  }

  async function submit<T>(
    contract: Contract<T>,
    input: unknown,
    call: (data: T) => Promise<Response>,
    navigation?: Navigation<void>,
  ) {
    const parsed = contract.safeParse(input);
    if (!parsed.success) {
      setSaved(false);
      setError(parsed.error.issues[0]?.message);
      return false;
    }
    return run(() => call(parsed.data), navigation);
  }

  return { run, submit, error, setError, pending, saved };
}

async function messageFor(res: Response | undefined) {
  if (res?.status === 404) return "That no longer exists. Refresh the page and try again.";
  const body = (await res?.json().catch(() => undefined)) as ErrorBody | undefined;
  return body?.message ?? body?.issues?.[0]?.message ?? "Couldn't save your change. Try again.";
}
