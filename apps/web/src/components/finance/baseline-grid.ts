import type { Baseline } from "@adulting/api";
import { BASELINE_MAX_YEARS, textFromCents } from "@adulting/shared";
import { centsFromTyped } from "@/lib/form-fields";

// The Baseline grid's state, in a plain module so it can be tested: one column per Baseline year, oldest first,
// holding what the user typed. Nothing changes on the server until the whole run is saved.

/** One Baseline year's column as typed: its income and expense totals and each Account's Dec 31 balance. */
export type GridYear = { year: string; income: string; expenses: string; balances: Record<string, string> };

/**
 * The year a "+ YYYY" header on the left adds: the next older year while there are fewer than 3, or `newestAllowed`
 * (the year before the first Budget Month, or last year with none) when there's no Baseline yet.
 */
export function olderYear(years: readonly GridYear[], newestAllowed: number): string | undefined {
  if (years.length >= BASELINE_MAX_YEARS) return undefined;
  const oldest = years[0];
  return String(oldest ? Number(oldest.year) - 1 : newestAllowed);
}

/** The year a "+ YYYY" header on the right adds: the next newer one while the newest is before `newestAllowed`. */
export function newerYear(years: readonly GridYear[], newestAllowed: number): string | undefined {
  const newest = years.at(-1);
  if (!newest || years.length >= BASELINE_MAX_YEARS || Number(newest.year) >= newestAllowed) return undefined;
  return String(Number(newest.year) + 1);
}

/** The run with a blank column added for `year`, kept oldest first. */
export function withYear(years: readonly GridYear[], year: string): GridYear[] {
  const added: GridYear = { year, income: "", expenses: "", balances: {} };
  return [...years, added].sort((a, b) => a.year.localeCompare(b.year));
}

/** The run without its oldest year: the only one that can go alone, so the run stays consecutive. */
export function withoutOldest(years: readonly GridYear[]): GridYear[] {
  return years.slice(1);
}

/** What a blank balance shows: the nearest older year's figure for the Account, which carries forward, or "No balance". */
export function carriedBalance(years: readonly GridYear[], year: string, accountId: string): string {
  const older = years.filter((each) => each.year < year).reverse();
  return older.map((each) => each.balances[accountId]?.trim()).find(Boolean) ?? "No balance";
}

/** A saved run, oldest first, as the grid shows it. */
export function gridYears(run: readonly Baseline[]): GridYear[] {
  return run.map((baseline) => ({
    year: baseline.year,
    income: textFromCents(baseline.incomeCents),
    expenses: textFromCents(baseline.expenseCents),
    balances: Object.fromEntries(baseline.balances.map((each) => [each.accountId, textFromCents(each.amountCents)])),
  }));
}

/**
 * What Save Baseline sends for the run, for `baselineInputSchema` to check: a blank balance is left out, a blank
 * total is left for the contract to ask for, and an unreadable figure is NaN so the contract refuses it.
 */
export function baselineInput(years: readonly GridYear[]) {
  return {
    years: years.map((each) => ({
      year: each.year,
      incomeCents: centsFromTyped(each.income) ?? undefined,
      expenseCents: centsFromTyped(each.expenses) ?? undefined,
      balances: Object.entries(each.balances).flatMap(([accountId, text]) => {
        const amountCents = centsFromTyped(text);
        return amountCents === null ? [] : [{ accountId, amountCents }];
      }),
    })),
  };
}

/** A refused save's body, as far as the grid reads it. */
type RefusalBody = { error?: string; message?: string; issues?: { message: string }[]; year?: string; accountId?: string };

/** The cell a refusal is about: an Account's balance for a year. */
export type GridCell = { year: string; accountId: string };

/**
 * What the grid shows for a refused save: a taken date names the Account and highlights its cell for that year;
 * the other refusals show the API's message, which names the year.
 */
export function gridError(
  body: RefusalBody | undefined,
  accounts: readonly { id: string; name: string }[],
): { message: string; cell?: GridCell } {
  const account = accounts.find(({ id }) => id === body?.accountId);
  if (body?.error === "baseline_date_taken" && body.year && account) {
    return {
      message: `${account.name} already has a balance of its own on Dec 31, ${body.year}. Delete that balance, or leave ${account.name}'s ${body.year} Baseline balance blank.`,
      cell: { year: body.year, accountId: account.id },
    };
  }
  return { message: body?.message ?? body?.issues?.[0]?.message ?? "Couldn't save your change. Try again." };
}

/**
 * What the grid shows when `baselineInputSchema` refuses the run: its first problem, led by the year it's in when
 * it's in one year's figures, so the user knows which column to fix.
 */
export function invalidRunMessage(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  years: readonly GridYear[],
): string {
  const [issue] = issues;
  if (!issue) return "Check the figures and try again.";
  const [, index] = issue.path;
  const year = typeof index === "number" ? years[index]?.year : undefined;
  return year ? `${year}: ${issue.message}` : issue.message;
}
