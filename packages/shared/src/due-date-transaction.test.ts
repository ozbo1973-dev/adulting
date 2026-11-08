import { describe, expect, it } from "vitest";
import { dueDateTransactionPrefill, type DueDatePrefillSource } from "./due-date-transaction";

const checkingId = "00000000-0000-4000-8000-000000000001";
const cardId = "00000000-0000-4000-8000-000000000002";
const housingId = "00000000-0000-4000-8000-000000000003";

/** A Due Date without Autopay, for $1,850.00 from checking under Housing. */
const rent: DueDatePrefillSource = {
  title: "Rent",
  amountCents: 185000,
  autopay: false,
  account: { id: checkingId, type: "checking" },
  category: { id: housingId, archived: false },
};

const today = "2026-10-20";

describe("dueDateTransactionPrefill", () => {
  it("describes the Transaction by the Due Date's title, at its amount", () => {
    expect(dueDateTransactionPrefill(rent, "2026-10-15", { today, paidFromAccountId: null })).toEqual({
      date: "2026-10-20",
      amountCents: 185000,
      description: "Rent",
      categoryId: housingId,
      accountId: checkingId,
      liabilityAccountId: null,
    });
  });

  it("leaves the amount blank for a Due Date without one", () => {
    const prefill = dueDateTransactionPrefill({ ...rent, amountCents: null }, "2026-10-15", { today, paidFromAccountId: null });
    expect(prefill.amountCents).toBeNull();
  });

  it("dates it today without Autopay, and on the date being marked with Autopay", () => {
    const options = { today, paidFromAccountId: null };
    expect(dueDateTransactionPrefill(rent, "2026-10-15", options).date).toBe("2026-10-20");
    expect(dueDateTransactionPrefill({ ...rent, autopay: true }, "2026-10-15", options).date).toBe("2026-10-15");
  });

  it("gives it the Due Date's Category, unless that's archived or unset", () => {
    const options = { today, paidFromAccountId: null };
    expect(dueDateTransactionPrefill(rent, "2026-10-15", options).categoryId).toBe(housingId);
    const archived = { ...rent, category: { id: housingId, archived: true } };
    expect(dueDateTransactionPrefill(archived, "2026-10-15", options).categoryId).toBeNull();
    expect(dueDateTransactionPrefill({ ...rent, category: null }, "2026-10-15", options).categoryId).toBeNull();
  });

  it("pays from a cash Account, whatever was paid from before", () => {
    const prefill = dueDateTransactionPrefill(rent, "2026-10-15", { today, paidFromAccountId: cardId });
    expect(prefill).toMatchObject({ accountId: checkingId, liabilityAccountId: null });
  });

  it("pays a liability, from the cash Account its latest linked Transaction was paid from, or none", () => {
    const card = { ...rent, account: { id: cardId, type: "credit_card" as const } };
    expect(dueDateTransactionPrefill(card, "2026-10-15", { today, paidFromAccountId: checkingId })).toMatchObject({
      accountId: checkingId,
      liabilityAccountId: cardId,
    });
    expect(dueDateTransactionPrefill(card, "2026-10-15", { today, paidFromAccountId: null })).toMatchObject({
      accountId: null,
      liabilityAccountId: cardId,
    });
  });

  it("prefills neither Account for an asset Account, or none", () => {
    const house = { ...rent, account: { id: cardId, type: "property" as const } };
    const options = { today, paidFromAccountId: checkingId };
    expect(dueDateTransactionPrefill(house, "2026-10-15", options)).toMatchObject({ accountId: null, liabilityAccountId: null });
    expect(dueDateTransactionPrefill({ ...rent, account: null }, "2026-10-15", options)).toMatchObject({
      accountId: null,
      liabilityAccountId: null,
    });
  });
});
