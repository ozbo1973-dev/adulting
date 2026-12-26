import {
  accountCreateSchema,
  accountUpdateSchema,
  balanceSnapshotUpdateSchema,
  dueDateUpdateSchema,
  plannedAmountSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
  transferCreateSchema,
  transferUpdateSchema,
} from "@adulting/validation";
import { describe, expect, it } from "vitest";
import {
  accountFields,
  dueDateFields,
  plannedAmountFields,
  snapshotFields,
  transactionFields,
  transferFields,
} from "./finance-text";

const CHECKING = "0b7e3c1a-3f4e-4a8b-9c1d-2e5f6a7b8c9d";
const SAVINGS = "1c8f4d2b-4a5f-4b9c-8d2e-3f6a7b8c9d0e";
const GROCERIES = "2d9a5e3c-5b6a-4cad-9e3f-4a7b8c9d0e1f";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function refusal(
  contract: { safeParse(input: unknown): { success: boolean; error?: { issues: { message: string }[] } } },
  input: unknown,
) {
  const result = contract.safeParse(input);
  return result.success ? undefined : result.error?.issues[0]?.message;
}

describe("an amount that can't be read", () => {
  // Left out, an edit's partial contract would keep the old amount and save the rest without a word.
  const unreadable = { amount: "12.3.4" };

  it("is refused by a Transaction's edit, not kept", () => {
    expect(
      refusal(
        transactionUpdateSchema,
        transactionFields(
          form({ ...unreadable, date: "2026-11-02", description: "Milk", categoryId: GROCERIES, accountId: CHECKING }),
        ),
      ),
    ).toBe("Enter an amount in dollars and cents");
  });

  it("is refused by a Transfer's edit, not kept", () => {
    expect(
      refusal(
        transferUpdateSchema,
        transferFields(form({ ...unreadable, date: "2026-11-02", fromAccountId: CHECKING, toAccountId: SAVINGS })),
      ),
    ).toBe("Enter an amount in dollars and cents");
  });

  it("is refused by a balance snapshot's edit, not kept", () => {
    expect(refusal(balanceSnapshotUpdateSchema, snapshotFields(form({ ...unreadable, date: "2026-11-02" })))).toBe(
      "Enter an amount in dollars and cents",
    );
  });

  it("is refused by a Due Date's edit, not kept", () => {
    expect(
      refusal(
        dueDateUpdateSchema,
        dueDateFields(form({ ...unreadable, title: "Rent", date: "2026-11-01", reminderDays: "3" })),
      ),
    ).toBeDefined();
  });

  it("is refused as a planned amount", () => {
    expect(refusal(plannedAmountSchema, plannedAmountFields(form(unreadable)))).toBe(
      "Enter an amount in dollars and cents",
    );
  });
});

describe("transactionFields", () => {
  it("reads a Transaction as its contract takes it, trimmed", () => {
    const fields = transactionFields(
      form({
        date: "2026-11-02",
        amount: " $1,234.50 ",
        description: " Milk ",
        categoryId: GROCERIES,
        accountId: CHECKING,
        liabilityAccountId: "",
      }),
    );

    expect(transactionCreateSchema.parse(fields)).toEqual({
      date: "2026-11-02",
      amountCents: 123_450,
      description: "Milk",
      categoryId: GROCERIES,
      accountId: CHECKING,
      liabilityAccountId: null,
    });
  });

  it("takes no liability as not a payment, so an edit unlinks one", () => {
    expect(transactionFields(form({})).liabilityAccountId).toBeNull();
    expect(transactionFields(form({ liabilityAccountId: SAVINGS })).liabilityAccountId).toBe(SAVINGS);
  });

  it("is refused without an amount", () => {
    expect(
      refusal(
        transactionCreateSchema,
        transactionFields(
          form({ date: "2026-11-02", amount: " ", description: "Milk", categoryId: GROCERIES, accountId: CHECKING }),
        ),
      ),
    ).toBe("Enter an amount in dollars and cents");
  });
});

describe("transferFields", () => {
  it("reads a Transfer as its contract takes it, a blank description as none", () => {
    const fields = transferFields(
      form({ date: "2026-11-02", amount: "500", description: "  ", fromAccountId: CHECKING, toAccountId: SAVINGS }),
    );

    expect(transferCreateSchema.parse(fields)).toEqual({
      date: "2026-11-02",
      amountCents: 50_000,
      description: "",
      fromAccountId: CHECKING,
      toAccountId: SAVINGS,
    });
  });
});

describe("snapshotFields", () => {
  it("reads a negative balance", () => {
    expect(snapshotFields(form({ date: "2026-11-02", amount: "-40.10" }))).toEqual({
      date: "2026-11-02",
      amountCents: -4_010,
    });
  });
});

describe("accountFields", () => {
  it("reads an Account as its contract takes it, a blank website as none", () => {
    const fields = accountFields(form({ name: " Joint ", type: "checking", collectionId: CHECKING, website: " " }));

    expect(accountCreateSchema.parse(fields)).toEqual({
      name: "Joint",
      type: "checking",
      collectionId: CHECKING,
      website: null,
    });
  });

  it("is refused without a type", () => {
    expect(refusal(accountUpdateSchema, accountFields(form({ name: "Joint", collectionId: CHECKING })))).toBe(
      "Choose an account type",
    );
  });
});
