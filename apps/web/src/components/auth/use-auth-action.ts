"use client";

import { useState } from "react";

/** A Better Auth client call's error, as far as choosing a message goes. Empty when the call threw. */
type AuthError = { status?: number; message?: string };

/** What a Better Auth client call resolves to. */
type AuthResult<T> = { data: T; error: null } | { data: null; error: AuthError };

/**
 * The message to show when a call fails. A string is used when Better Auth's error has no message, and when
 * the call throws. A function is given the error and returns the whole message, so it owns its own
 * `message ?? …` default; when the call throws it is given `{}`, so one written for a returned error also
 * gives the right message for a throw.
 */
type Fallback = string | ((error: AuthError) => string);

/** A contract from `@adulting/validation`, as far as checking a form's input goes. */
type Contract<T> = {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly { message: string }[] } };
};

/** Runs one Better Auth client call, resolving to its data or to the message to show. Never throws. */
export async function attempt<T>(
  call: () => Promise<AuthResult<T>>,
  fallback: Fallback,
): Promise<{ data: T; error?: never } | { data?: never; error: string }> {
  const result = await call().catch(() => undefined);
  if (result && !result.error) return { data: result.data };
  const error = result?.error ?? {};
  return { error: typeof fallback === "string" ? (error.message ?? fallback) : fallback(error) };
}

/**
 * The pending and error state of an email/password auth form. `initialError` is shown until the next call,
 * e.g. a failed Google or Microsoft sign-in that came back to the form.
 */
export function useAuthAction(initialError?: string) {
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState(false);

  /** Runs `call`, resolving to its data, or to `undefined` with the error shown. Pending ends before it resolves. */
  async function run<T extends object>(call: () => Promise<AuthResult<T>>, fallback: Fallback) {
    setError(undefined);
    setPending(true);
    const result = await attempt(call, fallback);
    setPending(false);
    if (result.error !== undefined) {
      setError(result.error);
      return undefined;
    }
    return result.data;
  }

  /**
   * Checks a form's `input` against its contract, showing the first problem if it fails; otherwise sends what
   * the contract made of it with `call`, as `run` does.
   */
  async function submit<T, D extends object>(
    contract: Contract<T>,
    input: unknown,
    call: (parsed: T) => Promise<AuthResult<D>>,
    fallback: Fallback,
  ) {
    const parsed = contract.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return undefined;
    }
    return run(() => call(parsed.data), fallback);
  }

  return { run, submit, pending, error, setError };
}
