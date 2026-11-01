import type { AccountType } from "@adulting/shared";
import { createAccount, createCollection } from "../budget";
import type { SeedPart } from ".";

const collections: { name: string; accounts: [name: string, type: AccountType, website?: string][] }[] = [
  {
    name: "Personal",
    accounts: [
      ["Wells Fargo Joint", "checking", "https://bank.example.com"],
      ["Ally Savings", "savings"],
      ["Joint Citi Card", "credit_card", "https://card.example.com"],
      ["Home Mortgage", "mortgage"],
      ["Home", "property"],
      ["Vanguard Brokerage", "investment", "https://invest.example.com"],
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

/**
 * The demo user's Collections, with cash, liability and asset Accounts, including Investment, Retirement and
 * Insurance. A few Accounts have a Website, always on a reserved example host, never a real institution.
 */
export const seedBudget: SeedPart = async ({ db, userId }) => {
  for (const { name, accounts } of collections) {
    const collection = await createCollection(db, userId, { name });
    for (const [accountName, type, website] of accounts) {
      await createAccount(db, userId, { name: accountName, type, collectionId: collection.id, website });
    }
  }
};
