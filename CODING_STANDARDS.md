# Coding standards

Read at review. Each rule is a judgement call that no lint, typecheck or test can make; anything mechanical belongs in `eslint.config.mjs` or a test instead.

## Migrations

**A generated migration is a draft.** Drizzle Kit writes the schema change for an empty table. When a migration adds a `NOT NULL`, defaulted, generated or identity column to a table that already holds rows, it must say what each existing row gets, and that value must be the right one, not just a valid one. Check that:

- existing rows get a value that means something, e.g. a creation-order column filled from `row_number() OVER (ORDER BY created_at, id)` rather than the physical order the identity happens to number them in;
- a sequence behind a filled identity column is moved past the filled values (`setval`);
- a migration that changes a populated table is called out in the PR's Merge Danger as a one-way door.

## Hand-kept lists

**Adding a member to a set means updating every list of that set.** When the diff adds a new HTTP method, route, enum value or `CategoryType`, find each place that lists the members by hand and check that it includes the new one. Prefer deriving the list from its source; failing that, a test that compares the two lists (as `apps/web/src/app/api/[...route]/route.test.ts` does for the methods Next routes).

## New fields

**A field every consumer must handle is required, not optional.** Typecheck then names each consumer that ignores it; an optional field lets them compile unchanged and silently drop it (the Baseline flag on snapshots reached Net worth, Investments and Year Totals but not Monthly Summary). Optional means "most consumers can ignore this". When the diff adds an optional field to a type that several views or loaders read, check each reader handles it, and prefer making it required on the type those readers take.

## Ordering

**Every list the user sees sorts on a unique key.** Lint rejects sorting by `createdAt` (order by `seq` for creation order; see `eslint.config.mjs`), but not other keys that can tie, such as a name or a date. End the `ORDER BY` on a key that is unique and means something; ids are random, so they break ties but don't order rows by when they were added. A test of the order adds rows in the same instant (`vi.useFakeTimers({ toFake: ["Date"] })`).

## Pages

**Every API request a page sends is covered by a flow in `apps/web/e2e/`.** API tests call the Hono app directly and never pass through Next's route handler or the page's client code. When the diff adds a page, or a button or form that calls the API, check that a Playwright flow clicks it.
