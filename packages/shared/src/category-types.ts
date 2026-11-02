/** A Category is for income or for expenses; it can't change once created. */
export const CATEGORY_TYPES = ["income", "expense"] as const;

export type CategoryType = (typeof CATEGORY_TYPES)[number];

/** Categories as they're offered: the active ones by type, and the archived ones apart, each in the order given. */
export function byStanding<T extends { type: CategoryType; archived: boolean }>(
  categories: readonly T[],
): { active: Record<CategoryType, T[]>; archived: T[] } {
  const active = Object.fromEntries(CATEGORY_TYPES.map((type) => [type, [] as T[]])) as Record<CategoryType, T[]>;
  const archived: T[] = [];
  for (const category of categories) (category.archived ? archived : active[category.type]).push(category);
  return { active, archived };
}
