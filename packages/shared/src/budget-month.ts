// A Budget Month is named by its calendar month, "YYYY-MM", which sorts as a string.
import { calendarDateIn } from "./calendar-date";
import { counted } from "./counted";

/** The month a calendar date ("YYYY-MM-DD") falls in. */
export function monthOf(date: string) {
  return date.slice(0, 7);
}

/** `timeZone` is the user's. */
export function monthIn(timeZone: string, instant: Date = new Date()) {
  return monthOf(calendarDateIn(timeZone, instant));
}

export function addMonths(month: string, count: number) {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (monthNumber - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The month's last calendar date, "YYYY-MM-DD". */
export function lastDayOf(month: string) {
  // Day 0 of the next month is this month's last day.
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()).padStart(2, "0")}`;
}

const monthFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/** A month for people, e.g. "2026-10" → "October 2026". */
export function formatMonth(month: string) {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * Why a Budget Month can't be removed while `transactions` of the Household's Transactions are dated in it, and what
 * to do: the API's refusal and the page's disabled Remove month say it alike.
 */
export function monthHasTransactionsReason(transactions: number) {
  return `Has ${counted(transactions, "transaction")} dated in it. Move or delete them to remove this month.`;
}

const shortMonth = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short" });

/** A month's short name for people, e.g. "2026-10" → "Oct". */
export function formatShortMonth(month: string): string {
  return shortMonth.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * A year for people, from the Budget Months it has ("YYYY-MM", in any order): "2026" when they run from
 * January to December, and otherwise with the months covered, e.g. "2026 (Oct–Dec)".
 */
export function yearLabel(year: string, months: readonly string[]) {
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined || (first === `${year}-01` && last === `${year}-12`)) return year;
  return first === last
    ? `${year} (${formatShortMonth(first)})`
    : `${year} (${formatShortMonth(first)}–${formatShortMonth(last)})`;
}
