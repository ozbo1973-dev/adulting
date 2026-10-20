// How Categories and their planned and actual amounts read, on server and client.
import { formatCents, type CategoryType } from "@adulting/shared";

export const categoryTypeHeadings: Record<CategoryType, string> = { income: "Income", expense: "Expenses" };

/** How far actual is from planned, in words: more income or spending than planned, or less. */
export function differenceText(type: CategoryType, differenceCents: number) {
  if (differenceCents === 0) return "On plan";
  const amount = formatCents(Math.abs(differenceCents));
  if (type === "income") return differenceCents > 0 ? `${amount} more` : `${amount} short`;
  return differenceCents > 0 ? `${amount} over` : `${amount} under`;
}

/** Bad news (less income, or more spending, than planned) stands out. */
export function differenceTone(type: CategoryType, differenceCents: number) {
  const worse = type === "income" ? differenceCents < 0 : differenceCents > 0;
  return worse ? "text-destructive" : "text-muted-foreground";
}
