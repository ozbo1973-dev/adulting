import type { Context } from "hono";
import type { BudgetFailure } from "../budget";

type Refusal = { status: 400 | 404 | 409; message?: string };

function transactions(count: number) {
  return count === 1 ? "1 transaction" : `${count} transactions`;
}

/** How each failure is answered; a "not found" carries no message, as if the thing didn't exist. */
function refusalFor(failure: BudgetFailure): Refusal {
  switch (failure.error) {
    case "collection_not_empty": {
      const accounts = failure.accounts === 1 ? "1 account" : `${failure.accounts} accounts`;
      return { status: 409, message: `Move or delete this collection's ${accounts} before deleting it.` };
    }
    case "snapshot_date_taken":
      return { status: 409, message: "This account already has a balance for that date. Edit that one instead." };
    case "negative_amount_owed":
      return { status: 400, message: "Enter what's owed on a liability as a positive amount." };
    case "month_taken":
      return { status: 409, message: "That month's budget has already been started." };
    case "not_cash_account":
      return { status: 400, message: "Record transactions in a cash account: checking, savings or cash." };
    case "not_liability_account":
      return { status: 400, message: "Link a payment to a credit card, loan, mortgage or other liability." };
    case "payment_not_expense":
      return { status: 400, message: "Only an expense can pay a card or loan. Choose an expense category." };
    case "account_must_stay_cash":
      return { status: 409, message: "This account has transactions or transfers out, so it must stay a cash account." };
    case "account_must_stay_liability":
      return { status: 409, message: "Payments are linked to this account, so it must stay a liability." };
    case "account_has_transactions":
      return { status: 409, message: `Delete or move this account's ${transactions(failure.transactions)} before deleting it.` };
    case "category_has_transactions":
      return { status: 409, message: `Delete or recategorize this category's ${transactions(failure.transactions)} before deleting it.` };
    case "transfer_not_from_cash":
      return { status: 400, message: "Transfer from a cash account: checking, savings or cash." };
    case "transfer_to_same_account":
      return { status: 400, message: "Transfer to a different account than the one it came from." };
    case "account_has_transfers": {
      const transfers = failure.transfers === 1 ? "1 transfer" : `${failure.transfers} transfers`;
      return { status: 409, message: `Delete or move this account's ${transfers} before deleting it.` };
    }
    case "not_found":
    case "collection_not_found":
    case "account_not_found":
    case "category_not_found":
      return { status: 404 };
  }
}

/** The response for a change to the Budget that didn't happen. */
export function failureResponse(c: Context, failure: BudgetFailure) {
  const { status, message } = refusalFor(failure);
  return c.json(message === undefined ? { error: failure.error } : { error: failure.error, message }, status);
}
