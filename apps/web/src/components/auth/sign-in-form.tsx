"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/auth/form-parts";
import { useAuthAction } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Whether a right password still needs a TOTP code to finish signing in. */
function needsCode(data: object) {
  return "twoFactorRedirect" in data && Boolean(data.twoFactorRedirect);
}

export function SignInForm({
  notice,
  initialError,
  socialSignIn,
  destination = "/",
}: {
  notice?: string;
  /** E.g. a failed Google or Microsoft sign-in, which comes back to this page as ?error=. */
  initialError?: string;
  socialSignIn?: React.ReactNode;
  /** Where signing in leads; an invite's page when they came from its link. */
  destination?: string;
}) {
  const { run, pending, error } = useAuthAction(initialError);
  /** Set once the password is right for someone with TOTP (an Administrator): a code from their app finishes signing in. */
  const [askingForCode, setAskingForCode] = useState(false);

  async function onCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
    await run(
      () => authClient.twoFactor.verifyTotp({ code }),
      "That code didn't match. Try the one your app shows now.",
      { navigateTo: () => destination },
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = await run(
      () =>
        authClient.signIn.email({
          email: String(form.get("email")),
          password: String(form.get("password")),
          // Also where a fresh verification link would lead; left off for the dashboard, as Better Auth then doesn't redirect.
          ...(destination === "/" ? {} : { callbackURL: destination }),
        }),
      ({ status, message }) =>
        // 403: email not verified; Better Auth has just sent a fresh verification link.
        status === 403
          ? "Verify your email before signing in. We've sent you a new verification link."
          : (message ?? "Couldn't sign in. Try again."),
      { navigateTo: (data) => (needsCode(data) ? undefined : destination) },
    );
    if (data && needsCode(data)) setAskingForCode(true);
  }

  if (askingForCode) {
    return (
      <form onSubmit={onCode} className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Enter your code</h2>
        <p className="text-sm text-muted-foreground">Enter the 6-digit code your authenticator app shows for Adulting.</p>
        <Field label="Code" id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" autoFocus />
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Sign in"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Sign in</h2>
      {notice && <FormMessage tone="info">{notice}</FormMessage>}
      {socialSignIn}
      <Field label="Email" id="email" type="email" autoComplete="email" />
      <Field label="Password" id="password" type="password" autoComplete="current-password" />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <div className="flex justify-between text-sm">
        <Link href="/forgot-password" className="text-muted-foreground underline-offset-4 hover:underline">
          Forgot password?
        </Link>
        <Link href={destination === "/" ? "/sign-up" : `/sign-up?next=${encodeURIComponent(destination)}`} className="underline-offset-4 hover:underline">
          Create an account
        </Link>
      </div>
    </form>
  );
}
