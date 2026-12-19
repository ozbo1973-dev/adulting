"use client";

import { useState } from "react";

import type { Contract } from "@/components/forms/use-api-action";
import { usePendingNavigation, type Navigation, type Outcome } from "@/components/forms/use-pending-navigation";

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

/**
 * Runs one Better Auth client call, resolving to its data or to the message to show. Never throws. When the
 * call throws, a function `fallback` is called with `{}`.
 */
export async function attempt<T>(call: () => Promise<AuthResult<T>>, fallback: Fallback): Promise<Outcome<T>> {
  const result = await call().catch(() => undefined);
  if (result && !result.error) return { data: result.data };
  const error = result?.error ?? {};
  return { error: typeof fallback === "string" ? (error.message ?? fallback) : fallback(error) };
}

/**
 * The pending and error state of an email/password auth form. `initialError` is shown until the next call,
 * e.g. a failed Google or Microsoft sign-in that came back to the form. A success that leads to another page is given
 * as `navigateTo`, not navigated to by the caller, so the form stays pending until then.
 */
export function useAuthAction(initialError?: string) {
  const [error, setError] = useState(initialError);
  const { run: runPending, pending } = usePendingNavigation();

  /**
   * Runs `call`, then goes where `navigateTo` says if it succeeded. Resolves to its data, or to `undefined` with the
   * error shown, without waiting for the navigation.
   */
  async function run<T extends object>(
    call: () => Promise<AuthResult<T>>,
    fallback: Fallback,
    navigation?: Navigation<T>,
  ) {
    setError(undefined);
    const { outcome } = await runPending(() => attempt(call, fallback), navigation);
    if (outcome.error !== undefined) {
      setError(outcome.error);
      return undefined;
    }
    return outcome.data;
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
    navigation?: Navigation<D>,
  ) {
    const parsed = contract.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return undefined;
    }
    return run(() => call(parsed.data), fallback, navigation);
  }

  return { run, submit, pending, error, setError };
}
