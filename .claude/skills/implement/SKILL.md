---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Map the change before writing code: dispatch an Explore subagent with the ticket and any `docs/agents/` guide it matches, and have it return the files to touch, the existing functions to copy, and the gotchas, with line ranges rather than file contents. Read in full only the files you'll edit.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, and single test files regularly.

When the work adds or changes a page, give the page a flow in `apps/web/e2e/` that sends each API request the page makes.

Once done, call the Skill tool with "code-review" to review the work, and apply the fixes you take from it.

Then run the final checks on the reviewed code: `pnpm typecheck`, `pnpm lint`, `pnpm test`, and, when a page changed, `pnpm test:e2e` (local Postgres from `pnpm db:up`). Commit only when all pass.

Commit your work to the current branch. If that branch is `main`, first create `feature/<issue#>-<slug>` (e.g. `feature/24-categories-budget-months`) and commit there.
