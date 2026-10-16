/** A Category is for income or for expenses; it can't change once created. */
export const CATEGORY_TYPES = ["income", "expense"] as const;

export type CategoryType = (typeof CATEGORY_TYPES)[number];
