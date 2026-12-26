"use client";

import type { SocialProvider } from "@adulting/api";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { providerNames } from "@/lib/social-providers";

export function SocialSignIn({ providers, destination = "/" }: { providers: SocialProvider[]; destination?: string }) {
  const [pending, setPending] = useState<SocialProvider>();

  if (providers.length === 0) return null;

  async function signIn(provider: SocialProvider) {
    setPending(provider);
    // Navigates away to the provider; a failure comes back to /sign-in as ?error=.
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: destination,
      errorCallbackURL: "/sign-in",
    });
    if (error) setPending(undefined);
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
      <p className="text-center text-sm text-muted-foreground">or</p>
    </div>
  );
}
