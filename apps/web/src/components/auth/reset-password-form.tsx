"use client";

import { PASSWORD_MIN_LENGTH, passwordSchema } from "@adulting/validation";
import { useRouter } from "next/navigation";
import { Field } from "@/components/auth/form-parts";
import { useAuthAction } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const { submit, pending, error } = useAuthAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reset = await submit(
      passwordSchema,
      new FormData(event.currentTarget).get("password"),
      (newPassword) => authClient.resetPassword({ newPassword, token }),
      "Couldn't reset your password. Request a new link.",
    );
    if (!reset) return;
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
