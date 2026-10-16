import type { Context } from "hono";
import type { BudgetFailure } from "../budget";

type Refusal = { status: 400 | 404 | 409; message?: string };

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
