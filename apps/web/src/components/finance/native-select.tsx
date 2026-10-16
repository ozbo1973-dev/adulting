import { ACCOUNT_GROUPS, ACCOUNT_TYPES, accountGroup, accountTypeLabel, type AccountGroup } from "@adulting/shared";
import type * as React from "react";
import { cn } from "@/lib/utils";

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none md:text-sm dark:bg-input/30",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

const groupLabels: Record<AccountGroup, string> = { cash: "Cash", liability: "Liabilities", asset: "Assets" };

/** The Account types, grouped as cash, liabilities and assets. */
export function AccountTypeSelect(props: React.ComponentProps<"select">) {
  return (
    <NativeSelect {...props}>
      {ACCOUNT_GROUPS.map((group) => (
        <optgroup key={group} label={groupLabels[group]}>
          {ACCOUNT_TYPES.filter((type) => accountGroup(type) === group).map((type) => (
            <option key={type} value={type}>
              {accountTypeLabel(type)}
            </option>
          ))}
        </optgroup>
      ))}
    </NativeSelect>
  );
}
