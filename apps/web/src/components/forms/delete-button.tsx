"use client";

import { ConfirmButton } from "@/components/forms/use-confirm";

/**
 * Deletes something once the user confirms in a dialog titled "Delete {what}?" (e.g. "Delete category?") showing
 * `confirmation`.
 */
export function DeleteButton({
  what,
  confirmation,
  disabled,
  onConfirm,
}: {
  /** What is deleted, as a lowercase noun, e.g. "category"; it names the dialog. */
  what: string;
  confirmation: string;
  disabled: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  return (
    <ConfirmButton
      variant="ghost"
      size="sm"
      disabled={disabled}
      confirmation={{ title: `Delete ${what}?`, message: confirmation, confirmLabel: "Delete", destructive: true }}
      onConfirm={onConfirm}
    >
      Delete
    </ConfirmButton>
  );
}
