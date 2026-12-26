# A single-id form of householdRowsById

`householdRowsById` (`packages/api/src/household-rows-by-id.ts`) stays the only way to check that the records a write names are the Household's. There is no single-id companion or overload, even though most callers check just one id.

## Why this is out of scope

Most calls look like this, with the id written twice:

```ts
(await householdRowsById(db, householdId, schema.category, [categoryId], columns)).get(categoryId);
```

A single-id form would remove that repetition, but it fails the deletion test in `CODING_STANDARDS.md`:

```ts
// The whole body. Its interface is the same five parameters, with `id` in place of `ids`.
export async function householdRowById(db, householdId, table, id, columns) {
  return (await householdRowsById(db, householdId, table, [id], columns)).get(id);
}
```

If it were deleted, each caller would only add back `[id]` and `.get(id)`. That makes it a pass-through: it renames a call, and its interface is about as large as its body.

It also wouldn't simplify the callers it is meant to help. Several ids are optional, and callers treat "no id given" differently from "an id that isn't the Household's":

```ts
const collections = await householdRowsById(db, householdId, schema.collection, [update.collectionId]);
if (update.collectionId !== undefined && !collections.has(update.collectionId))
  return { error: "collection_not_found" };
```

For a missing id, a single-id form could only return `undefined`, which is the same answer as "not the Household's". So those callers would still need their own check for a missing id. Making it reject a missing id would just move the check to every call site.

## Prior requests

- #237: "Explore a single-id form of householdRowsById"
