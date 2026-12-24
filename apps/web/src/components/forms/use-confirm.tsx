"use client";

import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogClose, Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type Confirmation = {
  /** The question, e.g. "Delete category?"; it names the dialog. */
  title: string;
  /** What confirming does. Line breaks in it are kept. */
  message: string;
  /** The button that confirms, named for the action, e.g. "Delete". */
  confirmLabel: string;
  /** Whether confirming deletes or removes something, which styles its button as destructive. */
  destructive: boolean;
};

type Asking = Confirmation & { answer: (confirmed: boolean) => void; returnFocus: Element | null };

/**
 * The app's confirmation, in place of the browser's popup. `ask` opens a dialog showing the question and resolves to
 * `true` once the user confirms, or `false` on Cancel, Esc or a click outside. Render `dialog` anywhere in the caller;
 * it portals itself over the page. Focus returns to whatever had it when `ask` was called, such as the button clicked.
 *
 *   const { ask, dialog } = useConfirm();
 *   async function remove() {
 *     if (!(await ask({ title: "Remove Blake?", message, confirmLabel: "Remove", destructive: true }))) return;
 *     ...
 *   }
 *   return <>{dialog}<Button onClick={() => void remove()}>Remove</Button></>;
 *
 * To confirm by typing, use `ConfirmByTyping`; for a confirmation whose refusal shows inside it, `ConfirmContent`.
 */
export function useConfirm() {
  const [asking, setAsking] = useState<Asking>();
  const [open, setOpen] = useState(false);
  // Read when the dialog closes, after `asking` may have rendered stale.
  const askingRef = useRef<Asking>(undefined);

  const ask = useCallback(
    (confirmation: Confirmation) =>
      new Promise<boolean>((answer) => {
        askingRef.current?.answer(false);
        const next = { ...confirmation, answer, returnFocus: document.activeElement };
        askingRef.current = next;
        setAsking(next);
        setOpen(true);
      }),
    [],
  );

  // A second answer to the same promise is ignored, so confirming then closing resolves `true`.
  function close(confirmed: boolean) {
    askingRef.current?.answer(confirmed);
    setOpen(false);
  }

  const dialog = asking && (
    <Dialog open={open} onOpenChange={(next) => !next && close(false)}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (asking.returnFocus instanceof HTMLElement) asking.returnFocus.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{asking.title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm whitespace-pre-line text-muted-foreground">{asking.message}</p>
        <div className="flex gap-2">
          <Button type="button" variant={asking.destructive ? "destructive" : "default"} onClick={() => close(true)}>
            {asking.confirmLabel}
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

  return { ask, dialog };
}
