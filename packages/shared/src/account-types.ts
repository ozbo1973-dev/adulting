// The Account types and their kinds (ADR 0001). Finance calculations decide what an Account counts
// towards from its kind: only cash Accounts take Transactions, liabilities are subtracted in net worth.

export type AccountKind = "cash" | "liability" | "asset";

const accountTypes = {
  checking: { kind: "cash", label: "Checking" },
  savings: { kind: "cash", label: "Savings" },
  cash: { kind: "cash", label: "Cash" },
  credit_card: { kind: "liability", label: "Credit Card" },
  loan: { kind: "liability", label: "Loan" },
  mortgage: { kind: "liability", label: "Mortgage" },
  other_liability: { kind: "liability", label: "Other liability" },
  property: { kind: "asset", label: "Property" },
  investment: { kind: "asset", label: "Investment" },
  retirement: { kind: "asset", label: "Retirement" },
  insurance: { kind: "asset", label: "Insurance" },
  other_asset: { kind: "asset", label: "Other asset" },
} as const satisfies Record<string, { kind: AccountKind; label: string }>;

export type AccountType = keyof typeof accountTypes;

/** Every Account type, cash first, then liabilities, then assets. */
export const ACCOUNT_TYPES = Object.keys(accountTypes) as [AccountType, ...AccountType[]];

export const ACCOUNT_KINDS: readonly AccountKind[] = ["cash", "liability", "asset"];

export function accountKind(type: AccountType): AccountKind {
  return accountTypes[type].kind;
}

export function isCashAccount(type: AccountType) {
  return accountKind(type) === "cash";
}

export function accountTypeLabel(type: AccountType) {
  return accountTypes[type].label;
}
