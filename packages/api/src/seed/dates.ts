// Dates for seed parts, worked out from the day the seed runs.

/** "YYYY-MM-DD" for the day `daysAgo` days before `today` (after it, if negative). */
export function daysBefore(today: Date, daysAgo: number) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
