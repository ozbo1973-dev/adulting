// The Account types and how they group (ADR 0001). Finance calculations decide what an Account counts
// towards from its group: only cash Accounts take Transactions, liabilities are subtracted in net worth.

export type AccountGroup = "cash" | "liability" | "asset";

const accountTypes = {
  checking: { group: "cash", label: "Checking" },
  savings: { group: "cash", label: "Savings" },
  cash: { group: "cash", label: "Cash" },
  credit_card: { group: "liability", label: "Credit Card" },
  loan: { group: "liability", label: "Loan" },
  mortgage: { group: "liability", label: "Mortgage" },
  other_liability: { group: "liability", label: "Other liability" },
  property: { group: "asset", label: "Property" },
  investment: { group: "asset", label: "Investment" },
  retirement: { group: "asset", label: "Retirement" },
  insurance: { group: "asset", label: "Insurance" },
  other_asset: { group: "asset", label: "Other asset" },
} as const satisfies Record<string, { group: AccountGroup; label: string }>;

export type AccountType = keyof typeof accountTypes;

/** Every Account type, cash first, then liabilities, then assets. */
export const ACCOUNT_TYPES = Object.keys(accountTypes) as [AccountType, ...AccountType[]];

export const ACCOUNT_GROUPS: readonly AccountGroup[] = ["cash", "liability", "asset"];

export function accountGroup(type: AccountType): AccountGroup {
  return accountTypes[type].group;
}

export function isCashAccount(type: AccountType) {
  return accountGroup(type) === "cash";
}

export function accountTypeLabel(type: AccountType) {
  return accountTypes[type].label;
}
