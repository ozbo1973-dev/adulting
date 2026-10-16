import { Button } from "@/components/ui/button";

/** Deletes something once the user confirms. */
export function DeleteButton({
  confirmation,
  disabled,
  onConfirm,
}: {
  confirmation: string;
  disabled: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={disabled}
      onClick={() => {
        if (confirm(confirmation)) void onConfirm();
      }}
    >
      Delete
    </Button>
  );
}
