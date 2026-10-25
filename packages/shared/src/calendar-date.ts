// Calendar dates ("YYYY-MM-DD"), such as a Balance Snapshot's, name a day rather than an instant.

/** The calendar date in `timeZone` at `instant`. */
export function calendarDateIn(timeZone: string, instant: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Whole days from one calendar date to another; negative when `to` is earlier. */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The calendar date `count` days after `date`; before it when negative. */
export function addDays(date: string, count: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
}

const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** A calendar date for people, e.g. "2026-03-01" → "Mar 1, 2026". */
export function formatCalendarDate(date: string) {
  // Midnight UTC, formatted in UTC, so no time zone moves it to a neighbouring day.
  return dayFormat.format(new Date(`${date}T00:00:00Z`));
}
