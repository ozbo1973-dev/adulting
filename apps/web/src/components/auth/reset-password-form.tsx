"use client";

import { PASSWORD_MIN_LENGTH, passwordSchema } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/auth/form-parts";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = passwordSchema.safeParse(new FormData(event.currentTarget).get("password"));
    if (!password.success) {
      setError(password.error.issues[0]?.message);
      return;
    }
    setPending(true);
    setError(undefined);
    const { error } = await authClient.resetPassword({ newPassword: password.data, token });
    setPending(false);
    if (error) {
      setError(error.message ?? "Couldn't reset your password. Request a new link.");
      return;
    }
    router.replace("/sign-in?reset=done");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Choose a new password</h2>
      <Field
        label={`New password (at least ${PASSWORD_MIN_LENGTH} characters)`}
        id="password"
        type="password"
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
      />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
