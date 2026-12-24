"use client";

import { useRef } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * What a plain confirm dialog shows, inside the caller's `Dialog`: the question, what it does (`children`, line breaks
 * kept), why it was refused if it was, and the button that does it beside Cancel. Cancel has focus on opening, so
 * pressing Enter straight away does nothing. To confirm by typing, use `ConfirmByTyping`; to ask from code, `useConfirm`.
 */
export function ConfirmContent({
  title,
  confirmLabel,
  destructive,
  error,
  pending,
  onConfirm,
  onCloseAutoFocus,
  children,
}: {
  title: string;
  confirmLabel: string;
  /** Whether confirming deletes or removes something, which styles its button as destructive. */
  destructive: boolean;
  error?: string;
  pending: boolean;
  onConfirm: () => void;
  onCloseAutoFocus?: React.ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
  children: React.ReactNode;
}) {
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <DialogContent
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel.current?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <p className="text-sm whitespace-pre-line text-muted-foreground">{children}</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex gap-2">
        <Button type="button" variant={destructive ? "destructive" : "default"} disabled={pending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <DialogClose asChild>
          <Button ref={cancel} type="button" variant="ghost">
            Cancel
          </Button>
        </DialogClose>
      </div>
    </DialogContent>
  );
}
