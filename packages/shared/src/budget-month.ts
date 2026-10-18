// A Budget Month is named by its calendar month, "YYYY-MM", which sorts as a string.

/** The month a calendar date ("YYYY-MM-DD") falls in. */
export function monthOf(date: string) {
  return date.slice(0, 7);
}

/** The month `count` months after `month` (before it, if negative). */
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
