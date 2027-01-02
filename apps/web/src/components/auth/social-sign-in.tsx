"use client";

import type { SocialProvider } from "@adulting/api";
import { useState } from "react";
import { attempt } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { providerNames } from "@/lib/social-providers";

export function SocialSignIn({ providers, destination = "/" }: { providers: SocialProvider[]; destination?: string }) {
  const [pending, setPending] = useState<SocialProvider>();
  const [error, setError] = useState<string>();

  if (providers.length === 0) return null;

  async function signIn(provider: SocialProvider) {
    setPending(provider);
    setError(undefined);
    // Navigates away to the provider; a failure there comes back to /sign-in as ?error=.
    const outcome = await attempt(
      () => authClient.signIn.social({ provider, callbackURL: destination, errorCallbackURL: "/sign-in" }),
      `Couldn't continue with ${providerNames[provider]}. Try again.`,
    );
    if (outcome.error !== undefined) {
      setPending(undefined);
      setError(outcome.error);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {providers.map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
          disabled={pending !== undefined}
          onClick={() => signIn(provider)}
        >
          {pending === provider ? "Redirecting…" : `Continue with ${providerNames[provider]}`}
        </Button>
      ))}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <p className="text-center text-sm text-muted-foreground">or</p>
    </div>
  );
}
