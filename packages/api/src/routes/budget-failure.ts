import type { Context } from "hono";
import type { BudgetFailure } from "../budget";

/** The response for a change to the Budget's structure that didn't happen. */
export function failureResponse(c: Context, failure: BudgetFailure) {
  if (failure.error === "collection_not_empty") {
    const accounts = failure.accounts === 1 ? "1 account" : `${failure.accounts} accounts`;
    return c.json(
      { error: failure.error, message: `Move or delete this collection's ${accounts} before deleting it.` },
      409,
    );
  }
  return c.json({ error: failure.error }, 404);
}
