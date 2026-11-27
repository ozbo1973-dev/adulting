"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** What the API's error bodies can carry: Zod issues (400) or an explanation (409). */
type ErrorBody = { message?: string; issues?: { message: string }[] };

/** A contract from `@adulting/validation`, as far as checking a form's input goes. */
export type Contract<T> = {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly { message: string }[] } };
};

/**
 * Runs one API call at a time and turns a failed response into a message to show. On success the page
 * is refreshed, so the server-rendered page shows the change, and `saved` is set until the next call.
 */
export function useApiAction() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  /** Runs `call`, resolving to whether it succeeded. For deletes and toggles; forms use `submit`. */
  async function run(call: () => Promise<Response>) {
    setPending(true);
    setError(undefined);
    setSaved(false);
    const res = await call().catch(() => undefined);
    setPending(false);
    if (res?.ok) {
      setSaved(true);
      router.refresh();
      return true;
    }
    setError(await messageFor(res));
    return false;
  }

  /**
   * Checks a form's `input` against its contract, showing the first problem if it fails; otherwise sends what
   * the contract made of it with `call`, as `run` does. Resolves to whether it was saved.
   */
  async function submit<T>(contract: Contract<T>, input: unknown, call: (data: T) => Promise<Response>) {
    const parsed = contract.safeParse(input);
    if (!parsed.success) {
      setSaved(false);
      setError(parsed.error.issues[0]?.message);
      return false;
    }
    return run(() => call(parsed.data));
  }

  return { run, submit, error, setError, pending, saved };
}

async function messageFor(res: Response | undefined) {
  if (res?.status === 404) return "That no longer exists. Refresh the page and try again.";
  const body = (await res?.json().catch(() => undefined)) as ErrorBody | undefined;
  return body?.message ?? body?.issues?.[0]?.message ?? "Couldn't save your change. Try again.";
}
