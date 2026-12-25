"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmContent } from "@/components/forms/confirm-content";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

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
 * it portals itself over the page. It shows `ConfirmContent`, so Cancel has focus on opening; focus returns to whatever
 * had it when `ask` was called, such as the button clicked. If the caller unmounts while asking, `ask` resolves `false`.
 *
 *   const { ask, dialog } = useConfirm();
 *   async function remove() {
 *     if (!(await ask({ title: "Remove Partner", message, confirmLabel: "Remove", destructive: true }))) return;
 *     ...
 *   }
 *   return <>{dialog}<Button onClick={() => void remove()}>Remove</Button></>;
 *
 * For a button that always asks, use `ConfirmButton`. To confirm by typing, use `ConfirmByTyping`; for a confirmation
 * whose refusal shows inside it, `ConfirmContent` in your own `Dialog`.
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

  // A caller that unmounts while asking, e.g. a row gone after a refresh, gets "no" rather than a promise left hanging.
  useEffect(() => () => askingRef.current?.answer(false), []);

  const dialog = asking && (
    <Dialog open={open} onOpenChange={(next) => !next && close(false)}>
      <ConfirmContent
        title={asking.title}
        confirmLabel={asking.confirmLabel}
        destructive={asking.destructive}
        pending={false}
        onConfirm={() => close(true)}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (asking.returnFocus instanceof HTMLElement) asking.returnFocus.focus();
        }}
      >
        {asking.message}
      </ConfirmContent>
    </Dialog>
  );

  return { ask, dialog };
}

/**
 * A button that asks `confirmation` (see `useConfirm`) when clicked, and runs `onConfirm` only once the user confirms.
 * Its other props go to the `Button`.
 *
 *   <ConfirmButton
 *     variant="ghost"
 *     size="sm"
 *     confirmation={{ title: "Archive category?", message, confirmLabel: "Archive", destructive: false }}
 *     onConfirm={() => setArchived(true)}
 *   >
 *     Archive
 *   </ConfirmButton>
 *
 * To ask from code instead, e.g. on only some paths through a handler, use `useConfirm`.
 */
export function ConfirmButton({
  confirmation,
  onConfirm,
  ...button
}: Omit<React.ComponentProps<typeof Button>, "onClick" | "asChild"> & {
  confirmation: Confirmation;
  onConfirm: () => unknown;
}) {
  const { ask, dialog } = useConfirm();

  async function onClick() {
    if (await ask(confirmation)) await onConfirm();
  }

  return (
    <>
      {dialog}
      <Button type="button" {...button} onClick={() => void onClick()} />
    </>
  );
}
