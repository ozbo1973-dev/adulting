"use client";

import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Submit = ReturnType<typeof useApiAction>["submit"];

/**
 * A form in a dialog, opened by `trigger`. It owns being open: a failed save stays open with the error
 * inside, a successful one closes, and Esc, an outside click or Cancel close it, losing unsaved changes.
 *
 * `save` gets the form and `useApiAction`'s `submit`, and returns what `submit` resolves to.
 *
 * Add: put it where the Add card was, with a button as the trigger and empty fields.
 *   <FormDialog title="Record a transfer" submitLabel="Add" trigger={<Button>Record a transfer</Button>}
 *     save={(form, submit) => submit(transferCreateSchema, transferFields(form), (json) => post({ json }))}>
 *     <TransferFields ... />
 *   </FormDialog>
 *
 * Edit: put it in the row's actions, with the row's Edit button as the trigger and the fields prefilled.
 *   <FormDialog title={`Edit ${name}`} trigger={<Button variant="ghost" size="sm">Edit</Button>} save={...}>
 *     <TransferFields transfer={transfer} ... />
 *   </FormDialog>
 *
 * Opened by the page instead, as the Transaction a paid date offers is: pass `open` and `onOpenChange` and no `trigger`.
 * `onOpenChange(false)` is told every close, a successful save's too.
 *
 * The dialog and the form are both named by `title`, so e2e finds them with `getByRole("dialog", { name })`.
 */
export function FormDialog({
  title,
  trigger,
  submitLabel = "Save",
  cancelLabel = "Cancel",
  open: controlledOpen,
  onOpenChange: tellOpenChange,
  save,
  children,
}: {
  title: string;
  /** One element, such as a `Button`; it opens the dialog. Left out when the caller controls `open`. */
  trigger?: React.ReactElement;
  submitLabel?: string;
  cancelLabel?: string;
  /** Set to control being open, with `onOpenChange`, rather than leave it to `trigger`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  save: (form: HTMLFormElement, submit: Submit) => Promise<boolean>;
  /** The form's fields. They mount each time the dialog opens, so `defaultValue`s start fresh. */
  children: React.ReactNode;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const { submit, error, setError, pending } = useApiAction();

  // The error is cleared on closing, not opening, as a controlled dialog opens without telling it.
  function onOpenChange(next: boolean) {
    setOwnOpen(next);
    tellOpenChange?.(next);
    if (!next) setError(undefined);
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await save(event.currentTarget, submit)) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} aria-label={title} className="flex flex-col gap-4">
          {children}
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {submitLabel}
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {cancelLabel}
              </Button>
            </DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
