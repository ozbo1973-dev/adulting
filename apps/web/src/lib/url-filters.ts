export type SearchParams = { [key: string]: string | string[] | undefined };

/** The params given once and not empty: a repeated one is dropped, and a form's "All" option sends its field empty. */
function givenParams(params: SearchParams): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
    ),
  );
}

/** Repeated params are dropped. With no `month` the list shows `thisMonth`; an empty one shows every month. */
export function filtersFrom<Result>(
  schema: { safeParse(input: Record<string, string>): Result },
  params: SearchParams,
  thisMonth: string,
): Result {
  const given = givenParams(params);
  if (params.month === undefined) given.month = thisMonth;
  return schema.safeParse(given);
}

type FieldSchema = { safeParse(input: unknown): { success: boolean; data?: unknown } };

/**
 * Each of `schema`'s fields read from `params` on its own, so a bad value drops only its own filter. A field left out,
 * empty or repeated is dropped too.
 */
export function eachFilterFrom<Shape extends Record<string, FieldSchema>>(
  schema: { shape: Shape },
  params: SearchParams,
): { [Key in keyof Shape]?: NonNullable<ReturnType<Shape[Key]["safeParse"]>["data"]> } {
  const given = givenParams(params);
  const filters: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(schema.shape)) {
    const parsed = field.safeParse(given[name]);
    if (parsed.success && parsed.data !== undefined) filters[name] = parsed.data;
  }
  return filters as { [Key in keyof Shape]?: NonNullable<ReturnType<Shape[Key]["safeParse"]>["data"]> };
}
