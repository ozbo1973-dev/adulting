"use client";

import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { Field } from "@/components/auth/form-parts";
import { useAuthAction } from "@/components/auth/use-auth-action";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** The secret an authenticator app is given, in groups of four to make typing it in easier. */
function setupKeyIn(totpURI: string) {
  const secret = new URL(totpURI).searchParams.get("secret") ?? "";
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

/** Shown when starting setup fails, or starts something other than TOTP. */
const startFailedMessage = "Couldn't start setting up your authenticator app. Try again.";

/**
 * An Administrator's TOTP setup: their password gets a secret for their authenticator app, shown as a QR code with its
 * setup key and link as fallbacks, and a code from the app confirms it. Confirming signs them in afresh, with TOTP on,
 * so the admin area opens.
 */
export function TotpSetupForm() {
  const router = useRouter();
  const [totpURI, setTotpURI] = useState<string>();
  const { run, pending, error, setError } = useAuthAction();

  async function onPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    // The client types enable's data as `any`; this is what Better Auth's endpoint returns.
    const data = await run<{ method: "otp" } | { method: "totp"; totpURI: string }>(
      () => authClient.twoFactor.enable({ password, method: "totp" }),
      startFailedMessage,
    );
    if (!data) return;
    if (data.method !== "totp") {
      setError(startFailedMessage);
      return;
    }
    setTotpURI(data.totpURI);
  }

  async function onCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
    const verified = await run(
      () => authClient.twoFactor.verifyTotp({ code }),
      "That code didn't match. Try the one your app shows now.",
    );
    if (!verified) return;
    router.replace("/admin");
    router.refresh();
  }

  if (!totpURI) {
    return (
      <form onSubmit={onPassword} className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Set up your authenticator app</h2>
        <p className="text-sm text-muted-foreground">
          Administrators sign in with a code from an authenticator app as well as their password. Enter your password to
          start.
        </p>
        <Field label="Password" id="password" type="password" autoComplete="current-password" />
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <Button type="submit" disabled={pending}>
          {pending ? "Starting…" : "Continue"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onCode} className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Add Adulting to your authenticator app</h2>
      <p className="text-sm text-muted-foreground">
        Scan this QR code with your authenticator app. Or add an account in it with the setup key below, or{" "}
        <a href={totpURI} className="underline underline-offset-4">
          open it in the app
        </a>{" "}
        on this device. Then enter the 6-digit code it shows.
      </p>
      <QRCodeSVG
        value={totpURI}
        size={192}
        marginSize={2}
        title="QR code for your authenticator app"
        role="img"
        aria-label="QR code for your authenticator app"
        className="self-center rounded-md"
      />
      <p className="rounded-md border bg-muted px-3 py-2 text-center font-mono text-sm break-all" aria-label="Setup key">
        {setupKeyIn(totpURI)}
      </p>
      <Field label="Code" id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking…" : "Turn on"}
      </Button>
    </form>
  );
}
