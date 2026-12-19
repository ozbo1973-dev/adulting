"use client";

import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * What a plain confirm dialog shows, inside the caller's `Dialog`: the question, what it does (`children`), why it
 * was refused if it was, and the button that does it beside Cancel. To confirm by typing, use `ConfirmByTyping`.
 */
export function ConfirmContent({
  title,
  confirmLabel,
  error,
  pending,
  onConfirm,
  children,
}: {
  title: string;
  confirmLabel: string;
  error?: string;
  pending: boolean;
  onConfirm: () => void;
  children: React.ReactNode;
}) {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">{children}</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex gap-2">
        <Button type="button" variant="destructive" disabled={pending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <DialogClose asChild>
          <Button type="button" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
      </div>
    </DialogContent>
  );
}
