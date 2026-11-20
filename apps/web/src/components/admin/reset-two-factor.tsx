"use client";

import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { getApiClient } from "@/lib/api-client";

/**
 * Reset 2FA, for another Administrator who has lost their authenticator app: after confirming, they're signed out and
 * set up TOTP again at their next sign-in. The Administrators page leaves it off the signed-in Administrator's own row.
 */
export function ResetTwoFactor({ administratorId, name }: { administratorId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { run, error, setError, pending } = useApiAction();
  const title = `Reset ${name}'s 2FA`;

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setError(undefined);
  }

  async function reset() {
    const done = await run(() =>
      getApiClient().api.v1.admin.administrators[":administratorId"]["reset-two-factor"].$post({ param: { administratorId } }),
    );
    if (done) setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={title}>
          Reset 2FA
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {name} will be signed out. At their next sign-in, with their password, they&apos;ll set up an authenticator app
          again. Do this only once you&apos;re sure it&apos;s them asking.
        </p>
        {error && <FormMessage tone="error">{error}</FormMessage>}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" disabled={pending} onClick={reset}>
            Reset 2FA
          </Button>
          <DialogClose asChild>
            <Button type="button" variant="ghost">
              Cancel
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
