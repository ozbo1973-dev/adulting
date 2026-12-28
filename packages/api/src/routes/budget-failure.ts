import { counted } from "@adulting/shared";
import type { BudgetFailure } from "../budget";
import type { CategoryUse } from "../categories";
import { refuseWith, type Refusal } from "./refusal";

function categoryUse({ transactions, plannedMonths }: CategoryUse) {
  const uses = [
    ...(transactions > 0 ? [`has ${counted(transactions, "transaction")}`] : []),
    ...(plannedMonths > 0 ? [`is planned in ${counted(plannedMonths, "budget month")}`] : []),
  ];
  return uses.join(" and ");
}

/** A "not found" carries no message, as if the thing didn't exist. */
function refusalFor(failure: BudgetFailure): Refusal {
  switch (failure.error) {
    case "collection_not_empty":
      return {
        status: 409,
        message: `Move or delete this collection's ${counted(failure.accounts, "account")} before deleting it.`,
      };
    case "snapshot_date_taken":
      return { status: 409, message: "This account already has a balance for that date. Edit that one instead." };
    case "negative_amount_owed":
      return { status: 400, message: "Enter what's owed on a liability as a positive amount." };
    case "month_taken":
      return { status: 409, message: "That month's budget has already been started." };
    case "month_has_transactions":
      return {
        status: 409,
        message: `Has ${counted(failure.transactions, "transaction")} dated in it. Move or delete them to remove this month.`,
        details: { transactions: failure.transactions },
      };
    case "not_cash_account":
      return { status: 400, message: "Record transactions in a cash account: checking, savings or cash." };
    case "not_liability_account":
      return { status: 400, message: "Link a payment to a credit card, loan, mortgage or other liability." };
    case "payment_not_expense":
      return { status: 400, message: "Only an expense can pay a card or loan. Choose an expense category." };
    case "account_must_stay_cash":
      return {
        status: 409,
        message: "This account has transactions or transfers out, so it must stay a cash account.",
      };
    case "account_must_stay_liability":
      return { status: 409, message: "Payments are linked to this account, so it must stay a liability." };
    case "account_has_transactions":
      return {
        status: 409,
        message: `Delete or move this account's ${counted(failure.transactions, "transaction")} before deleting it.`,
      };
    case "category_in_use":
      return {
        status: 409,
        message: `This category ${categoryUse(failure)}, so it can't be deleted. Archive it instead.`,
      };
    case "category_archived":
      return { status: 409, message: "This category is archived. Restore it before using it again." };
    case "transfer_not_from_cash":
      return { status: 400, message: "Transfer from a cash account: checking, savings or cash." };
    case "transfer_to_same_account":
      return { status: 400, message: "Transfer to a different account than the one it came from." };
    case "account_has_transfers":
      return {
        status: 409,
        message: `Delete or move this account's ${counted(failure.transfers, "transfer")} before deleting it.`,
      };
    case "baseline_overlaps_budget":
      return {
        status: 409,
        message: `Your budget already covers ${failure.year}, so it can't have a Baseline. Remove ${failure.year} and save again.`,
        details: { year: failure.year },
      };
    case "baseline_date_taken":
      return {
        status: 409,
        message: `An account already has a balance of its own on Dec 31, ${failure.year}. Delete that balance, or leave the account's ${failure.year} Baseline balance blank.`,
        details: { year: failure.year, accountId: failure.accountId },
      };
    case "baseline_balance":
      return { status: 409, message: "This is a Baseline balance. Change it with your Baseline instead." };
    case "month_drops_baseline":
      return {
        status: 409,
        message:
          "Your budget would cover years that have a Baseline. Confirm removing those Baselines to add this month.",
        details: { years: failure.years },
      };
    case "not_found":
    case "collection_not_found":
    case "account_not_found":
    case "category_not_found":
      return { status: 404 };
  }
}

export const failureResponse = refuseWith(refusalFor);
