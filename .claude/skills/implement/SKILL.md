---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

When the work adds or changes a page, give the page a flow in `apps/web/e2e/` that sends each API request the page makes, and run `pnpm test:e2e` (local Postgres from `pnpm db:up`) once at the end.

Once done, call the Skill tool with "code-review" to review the work.

Commit your work to the current branch. If that branch is `main`, first create `feature/<issue#>-<slug>` (e.g. `feature/24-categories-budget-months`) and commit there.
