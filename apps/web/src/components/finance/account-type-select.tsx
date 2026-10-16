import { ACCOUNT_KINDS, ACCOUNT_TYPES, accountKind, accountTypeLabel, type AccountKind } from "@adulting/shared";
import type * as React from "react";
import { NativeSelect } from "@/components/ui/native-select";

const kindLabels: Record<AccountKind, string> = { cash: "Cash", liability: "Liabilities", asset: "Assets" };

/** The Account types, grouped by kind: cash, liabilities and assets. */
export function AccountTypeSelect(props: React.ComponentProps<"select">) {
  return (
    <NativeSelect {...props}>
      {ACCOUNT_KINDS.map((kind) => (
        <optgroup key={kind} label={kindLabels[kind]}>
          {ACCOUNT_TYPES.filter((type) => accountKind(type) === kind).map((type) => (
            <option key={type} value={type}>
              {accountTypeLabel(type)}
            </option>
          ))}
        </optgroup>
      ))}
    </NativeSelect>
  );
}
