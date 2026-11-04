export type SearchParams = { [key: string]: string | string[] | undefined };

/**
 * The list filters in the URL, parsed with `schema`. Blank and repeated params are dropped. With no `month` the
 * list shows `thisMonth`; an empty one shows every month.
 */
export function filtersFrom<Result>(
  schema: { safeParse(input: Record<string, string>): Result },
  params: SearchParams,
  thisMonth: string,
): Result {
  const given = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""),
  );
  if (params.month === undefined) given.month = thisMonth;
  return schema.safeParse(given);
}
