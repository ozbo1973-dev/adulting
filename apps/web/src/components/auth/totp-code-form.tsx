"use client";

import { Field } from "@/components/auth/form-parts";
import { useAuthAction } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Asks for the 6-digit code an authenticator app shows, and leads to `destination` once it's accepted. */
export function TotpCodeForm({
  destination,
  submitLabel,
  autoFocus,
  children,
}: {
  destination: string;
  submitLabel: string;
  autoFocus?: boolean;
  /** What sits above the Code field. */
  children: React.ReactNode;
}) {
  const { run, pending, error } = useAuthAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
    await run(
      () => authClient.twoFactor.verifyTotp({ code }),
      "That code didn't match. Try the one your app shows now.",
      { navigateTo: () => destination },
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {children}
      <Field
        label="Code"
        id="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        autoFocus={autoFocus}
      />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : submitLabel}
      </Button>
    </form>
  );
}
