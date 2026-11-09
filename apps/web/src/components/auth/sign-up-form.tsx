"use client";

import { PASSWORD_MIN_LENGTH, passwordSchema } from "@adulting/validation";
import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/auth/form-parts";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignUpForm({
  socialSignIn,
  destination = "/",
}: {
  socialSignIn?: React.ReactNode;
  /** Where the verification link leads; an invite's page when they came from its link. */
  destination?: string;
}) {
  const [error, setError] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = passwordSchema.safeParse(form.get("password"));
    if (!password.success) {
      setError(password.error.issues[0]?.message);
      return;
    }
    setPending(true);
    setError(undefined);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")),
      email,
      password: password.data,
      callbackURL: destination,
    });
    setPending(false);
    if (error) {
      setError(error.message ?? "Couldn't create your account. Try again.");
      return;
    }
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Check your email</h2>
        <FormMessage tone="info">
          We sent a verification link to {sentTo}. Open it to finish setting up your account.
        </FormMessage>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Create an account</h2>
      {socialSignIn}
      <Field label="Name" id="name" autoComplete="name" />
      <Field label="Email" id="email" type="email" autoComplete="email" />
      <Field
        label={`Password (at least ${PASSWORD_MIN_LENGTH} characters)`}
        id="password"
        type="password"
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
      />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={destination === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(destination)}`} className="text-foreground underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
