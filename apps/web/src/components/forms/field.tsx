import { cloneElement, useId, type ReactElement, type ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * A form control with its label above it. The label names `children`, its one control (an `Input`, `NativeSelect`
 * or another element taking an `id`), which gets an id of its own, unique on the page however many forms it's in.
 * `className` places the field, e.g. "sm:col-span-2".
 *
 *   <Field label="Amount"><Input name="amount" inputMode="decimal" /></Field>
 */
export function Field({
  label,
  className,
  children,
}: {
  label: ReactNode;
  className?: string;
  children: ReactElement<{ id?: string }>;
}) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={id}>{label}</Label>
      {cloneElement(children, { id })}
    </div>
  );
}
