"use client";

import { useConfirm } from "@/components/forms/use-confirm";
import { Button } from "@/components/ui/button";

/** Deletes something once the user confirms `confirmation` in a dialog. */
export function DeleteButton({
  confirmation,
  disabled,
  onConfirm,
}: {
  confirmation: string;
  disabled: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const { ask, dialog } = useConfirm();

  async function onClick() {
    if (await ask({ title: "Delete?", message: confirmation, confirmLabel: "Delete", destructive: true })) {
      await onConfirm();
    }
  }

  return (
    <>
      {dialog}
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => void onClick()}>
        Delete
      </Button>
    </>
  );
}
