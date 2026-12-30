import { Input } from "@/components/ui/input";
import { Field } from "./field";

export function TextField({ label, ...props }: { label: string; name: string } & React.ComponentProps<"input">) {
  return (
    <Field label={label}>
      <Input {...props} />
    </Field>
  );
}
