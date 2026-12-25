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

## Modules

Modules should be deep: a lot of behaviour behind a small interface. The terms used here (module, interface, seam, adapter, depth, leverage, locality) are defined in `.claude/skills/codebase-design/SKILL.md`.

**The second copy goes into a module.** If the diff writes logic that already exists elsewhere, it uses that module, or makes it deeper, instead of copying it. Examples are reading a form, checking that a record is the Household's, a form's pending and error state, and the "1 thing / n things" wording. Search the repo for each piece of logic the diff adds. If no module exists yet and the diff makes the second copy, extract one. The finance readers in `finance-text.ts` and `Field` in `components/forms/field.tsx` were both extracted this way. Before them, each form read its amounts and wired its label ids by hand, and one copy silently dropped an amount it couldn't read.

**A new module passes the deletion test.** Imagine deleting it. If its callers would get more complex, it is earning its keep. If its callers would barely change, it is a pass-through: it only renames a call, or its interface is about as large as its body. Reject pass-throughs. A generic `deleteX(table, householdId, id)` that wraps a three-line delete is one. So is a route builder whose options repeat every line of the route it builds.

**Keep the interface small; one caller's needs stay with that caller.** When the diff adds a prop, option or flag to a shared module, ask how many callers need it. If only one does, that caller keeps its own version and the module stays as it is. For example, the Baseline grid reads its own refused saves, to highlight the cell one is about, rather than giving `useApiAction` the refused body. Social sign-in keeps its own pending state rather than adding a "which provider" mode to a shared hook.

**Tests go through the interface.** A module's tests call it the way its callers do. A test that reaches past the interface into internals, or mocks a dependency the module creates itself, means the module is the wrong shape. The fix is to change the module: accept the dependency as a parameter, or return a result instead of causing a side effect.

**A seam needs two adapters.** With one adapter, the seam is hypothetical. A real second adapter, such as the fake Google calendar beside the real one, justifies it.

## Comments

**A comment says what the code can't.** It carries the why: a constraint, a gotcha, an order or invariant the type can't express, the reason the obvious version is wrong. When the diff adds a comment whose words could be read back off the name, signature and body beneath it, flag it for deletion; if the code is unclear without it, the fix is a better name or a simpler shape, not the comment. For example, `/** A grid column for \`year\` with nothing typed in. */` above `column(year)`, which returns blank fields, restates the code; `/** The saved run, oldest first. */` on `run: Baseline[]` earns its line, because the type can't say the order. The tooltip helper in `apps/web/e2e/app-shell.spec.ts` is the model of a long comment that earns its length: it explains the grace area that makes a plain hover fail.

**A changed line's comment changes with it.** When the diff changes what code does, check the comments on and above it still describe it, and that the diff leaves no commented-out code behind.

## Pages

**Every API request a page sends is covered by a flow in `apps/web/e2e/`.** API tests call the Hono app directly and never pass through Next's route handler or the page's client code. When the diff adds a page, or a button or form that calls the API, check that a Playwright flow clicks it.
