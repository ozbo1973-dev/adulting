"use client";

import type { ConnectedAccountUse, SignInMethods as Methods, SocialProvider } from "@adulting/api";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { attempt } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { lastSignInMethodMessage, providerNames, removeErrorMessage } from "@/lib/social-providers";

const useLabels: Record<ConnectedAccountUse, string> = { "sign-in": "Sign-in", calendar: "Calendar" };

export function SignInMethods({
  methods,
  providers,
  email,
  initialError,
}: {
  methods: Methods;
  /** Providers that can be connected (their OAuth clients are configured). */
  providers: SocialProvider[];
  /** Where a set-password link is sent. */
  email: string;
  initialError?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string>();
  const [pending, setPending] = useState<string>();
  const onlyMethod = methods.password ? !methods.password.removable : methods.connectedAccounts.length === 1;
  const connected = new Set(methods.connectedAccounts.map((account) => account.provider));

  async function remove(accountId: string) {
    setPending(accountId);
    setError(undefined);
    setNotice(undefined);
    const outcome = await attempt(
      () => authClient.unlinkAccount({ accountId }),
      (error) => removeErrorMessage(error.code),
    );
    setPending(undefined);
    if (outcome.error !== undefined) {
      setError(outcome.error);
      return;
    }
    router.refresh();
  }

  async function connect(provider: SocialProvider) {
    setPending(provider);
    setError(undefined);
    // Navigates away to the provider; a failure there comes back to /settings as ?error=.
    const outcome = await attempt(
      () => authClient.linkSocial({ provider, callbackURL: "/settings", errorCallbackURL: "/settings" }),
      "Couldn't connect that Google or Microsoft account. Try again.",
    );
    if (outcome.error !== undefined) {
      setPending(undefined);
      setError(outcome.error);
    }
  }

  async function setPassword() {
    setPending("password");
    setError(undefined);
    // A reset link adds a password to an account that has none.
    const outcome = await attempt(
      () => authClient.requestPasswordReset({ email, redirectTo: "/reset-password" }),
      "Couldn't send the link. Try again.",
    );
    setPending(undefined);
    if (outcome.error !== undefined) {
      setError(outcome.error);
      return;
    }
    setNotice(`We've sent a link to ${email}. Open it to set your password.`);
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h3 className="font-medium">Connected Accounts</h3>
        {methods.connectedAccounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No Google or Microsoft accounts connected.</p>
        ) : (
          <Card className="gap-0 py-0 shadow-none">
            <ul className="flex flex-col divide-y">
              {methods.connectedAccounts.map((account) => (
                <li key={account.id} className="flex items-center justify-between gap-4 p-3">
                  <div className="flex flex-col gap-1">
                    <span className="text-sm font-medium">{providerNames[account.provider]}</span>
                    {account.email && <span className="text-sm text-muted-foreground">{account.email}</span>}
                    <span className="flex gap-1">
                      {account.uses.map((use) => (
                        <span
                          key={use}
                          className="rounded-sm bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground"
                        >
                          {useLabels[use]}
                        </span>
                      ))}
                    </span>
                  </div>
                  <RemoveButton
                    removable={account.removable}
                    pending={pending === account.id}
                    disabled={pending !== undefined}
                    onClick={() => remove(account.id)}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
        {providers
          .filter((provider) => !connected.has(provider))
          .map((provider) => (
            <Button
              key={provider}
              variant="outline"
              className="self-start"
              disabled={pending !== undefined}
              onClick={() => connect(provider)}
            >
              {pending === provider ? "Redirecting…" : `Connect ${providerNames[provider]}`}
            </Button>
          ))}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-medium">Password</h3>
        <Card className="flex-row items-center justify-between gap-4 p-3 shadow-none">
          <span className="text-sm">
            {methods.password ? "You can sign in with your email and password." : "No password set."}
          </span>
          {methods.password ? (
            <RemoveButton
              removable={methods.password.removable}
              pending={pending === methods.password.id}
              disabled={pending !== undefined}
              onClick={() => methods.password && remove(methods.password.id)}
            />
          ) : (
            <Button variant="outline" size="sm" disabled={pending !== undefined} onClick={setPassword}>
              {pending === "password" ? "Sending…" : "Set a password"}
            </Button>
          )}
        </Card>
      </section>

      {onlyMethod && <FormMessage tone="info">{lastSignInMethodMessage}</FormMessage>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {notice && <FormMessage tone="info">{notice}</FormMessage>}
    </div>
  );
}

function RemoveButton({
  removable,
  pending,
  disabled,
  onClick,
}: {
  removable: boolean;
  pending: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button variant="outline" size="sm" disabled={disabled || !removable} onClick={onClick}>
      {pending ? "Removing…" : "Remove"}
    </Button>
  );
}
