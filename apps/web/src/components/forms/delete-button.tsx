"use client";

import { ConfirmButton } from "@/components/forms/use-confirm";

export function DeleteButton({
  what,
  confirmation,
  disabled,
  onConfirm,
}: {
  /** A lowercase noun, e.g. "category". */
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
