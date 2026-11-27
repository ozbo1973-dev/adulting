"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/auth/form-parts";
import { useAuthAction } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ForgotPasswordForm() {
  const { run, pending, error } = useAuthAction();
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const requested = await run(
      () =>
        authClient.requestPasswordReset({
          email: String(form.get("email")),
          redirectTo: "/reset-password",
        }),
      "Couldn't send a reset link. Try again.",
    );
    if (requested) setSent(true);
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Check your email</h2>
        <FormMessage tone="info">
          If an account uses that email, we&apos;ve sent it a link to reset the password.
        </FormMessage>
        <Link href="/sign-in" className="text-sm underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Reset your password</h2>
      <Field label="Email" id="email" type="email" autoComplete="email" />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </Button>
      <Link href="/sign-in" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
