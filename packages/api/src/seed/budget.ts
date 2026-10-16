import type { AccountType } from "@adulting/shared";
import { createAccount, createCollection } from "../budget";
import type { SeedPart } from ".";

const collections: { name: string; accounts: [name: string, type: AccountType][] }[] = [
  {
    name: "Personal",
    accounts: [
      ["Wells Fargo Joint", "checking"],
      ["Ally Savings", "savings"],
      ["Joint Citi Card", "credit_card"],
      ["Home Mortgage", "mortgage"],
      ["Home", "property"],
      ["Vanguard Brokerage", "investment"],
      ["Fidelity 401(k)", "retirement"],
      ["Whole Life Policy", "insurance"],
    ],
  },
  {
    name: "Rental property",
    accounts: [
      ["Rental Checking", "checking"],
      ["Rental Mortgage", "mortgage"],
      ["Maple Street Rental", "property"],
    ],
  },
];

/** The demo user's Collections, with cash, liability and asset Accounts, including Investment, Retirement and Insurance. */
export const seedBudget: SeedPart = async ({ db, userId }) => {
  for (const { name, accounts } of collections) {
    const collection = await createCollection(db, userId, { name });
    for (const [accountName, type] of accounts) {
      await createAccount(db, userId, { name: accountName, type, collectionId: collection.id });
    }
  }
};
