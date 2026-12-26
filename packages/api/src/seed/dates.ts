/** "YYYY-MM-DD", in local time; a negative `daysAgo` counts forward. */
export function daysBefore(today: Date, daysAgo: number) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
