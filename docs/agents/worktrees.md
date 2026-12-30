# Working in a worktree

For an agent in its own git worktree (`.claude/worktrees/<name>`), such as an `implement-spec` implementer. A worktree is a fresh checkout: no `node_modules` and no `.env`.

## Setup

1. Check `git rev-parse HEAD` equals the branch you were told to build on; if not, `git reset --hard <that branch>`. Then create your own branch.
2. With no `node_modules`, run `pnpm install --frozen-lockfile --offline`: the pnpm store already holds every package.

## Running commands

Your shell starts in the worktree. Run each command there, with paths relative to it, one short command per call. A `cd "<absolute path>" && …` prefix or a long `&&` chain is refused as "too complex to verify that it stays inside the worktree".

- **Unit tests:** `pnpm vitest run <file>` from the worktree root. The root `vitest.config.mts` holds the PGlite database setup, so a run from a package directory has no database.
- **Lint:** `pnpm lint:changed`, which lints what your branch changed since `main` (pass another base ref to compare with that).
- **e2e:** needs the local Postgres and `.env`, which a worktree lacks; CI runs it on every push to a PR, unless the PR changes only docs or agent files.

## Editing files

Edit and create files with the Edit and Write tools. Leave any CRLF line endings Windows tools write: `.gitattributes` turns them into LF on `git add`.

## Migrations

- **Generate, never hand-write:** `DATABASE_URL=postgres://localhost:5432/unused pnpm db:generate`. Drizzle Kit doesn't connect, but `packages/database/drizzle.config.ts` reads the URL from `.env`, which a worktree lacks.
- **A number clash on merge:** another branch merged a migration with your number first. Keep the integration branch's `migrations/meta/_journal.json`, delete your `NNNN_*.sql` and `meta/NNNN_snapshot.json`, and re-run `db:generate`: it numbers yours after theirs.
