// How a Budget Month's plan compares with what happened: each Category's actual is the sum of the
// month's Transactions in it (ADR 0001: cash basis, so only cash moving in or out counts).
import { CATEGORY_TYPES, type CategoryType } from "./category-types";

/** A Category; an archived one takes nothing new but still shows in history, marked (ADR 0004). */
type CategoryLike = { id: string; name: string; type: CategoryType; archived: boolean };

/** A Category in a month's plan, with its planned amount in cents. */
export type PlanLine = CategoryLike & { plannedCents: number };

/** The sum of one Category's Transactions in a month, in cents. */
export type ActualLine = { categoryId: string; actualCents: number };

/** One Category's planned and actual amounts; the difference is actual minus planned. */
export type ComparedLine = CategoryLike & {
  /** Whether the month's plan includes the Category; one it doesn't is planned at zero. */
  planned: boolean;
  plannedCents: number;
  actualCents: number;
  differenceCents: number;
};

export type ComparedTotals = { lines: ComparedLine[]; plannedCents: number; actualCents: number; differenceCents: number };

/**
 * The month's income and expenses, planned vs actual. Lines follow the plan's order, then any Category
 * with Transactions but no plan this month, in `categories` order.
 */
export function planVsActual({
  categories,
  plan,
  actuals,
}: {
  /** Every Category in the Budget, in the order they are listed. */
  categories: readonly CategoryLike[];
  plan: readonly PlanLine[];
  actuals: readonly ActualLine[];
}): Record<CategoryType, ComparedTotals> {
  const actualOf = new Map(actuals.map((line) => [line.categoryId, line.actualCents]));
  const plannedIds = new Set(plan.map((line) => line.id));
  const lines: ComparedLine[] = [
    ...plan.map(({ id, name, type, archived, plannedCents }) => compared({ id, name, type, archived }, true, plannedCents)),
    ...categories
      .filter((category) => !plannedIds.has(category.id) && actualOf.has(category.id))
      .map(({ id, name, type, archived }) => compared({ id, name, type, archived }, false, 0)),
  ];

  function compared(category: CategoryLike, planned: boolean, plannedCents: number): ComparedLine {
    const actualCents = actualOf.get(category.id) ?? 0;
    return { ...category, planned, plannedCents, actualCents, differenceCents: actualCents - plannedCents };
  }

  return Object.fromEntries(
    CATEGORY_TYPES.map((type) => {
      const ofType = lines.filter((line) => line.type === type);
      const plannedCents = ofType.reduce((sum, line) => sum + line.plannedCents, 0);
      const actualCents = ofType.reduce((sum, line) => sum + line.actualCents, 0);
      return [type, { lines: ofType, plannedCents, actualCents, differenceCents: actualCents - plannedCents }];
    }),
  ) as Record<CategoryType, ComparedTotals>;
}
