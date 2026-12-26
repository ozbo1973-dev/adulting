# AGENTS.md

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues on `ozbo1973-dev/adulting` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, plus `parent-spec` to mark the spec issue that tickets hang off. See `docs/agents/triage-labels.md`.

Rejected enhancements are recorded in `docs/out-of-scope/`, not the `.out-of-scope/` the triage skill names.

A PR body lists work left for a later issue under `## Deferred`; a spec PR gathers its tickets' sections into one `needs-triage` issue.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Finance views

Adding or changing a finance page or view: see `docs/agents/finance-view.md` for the files to copy and the gotchas.

### Reminder sources

Adding Reminders to a record, or changing how one's are sent: see `docs/agents/reminder-source.md`.

### Worktrees

Working in a git worktree (`.claude/worktrees/`): see `docs/agents/worktrees.md` for setup, running tests, and migrations.

### Agent labels

Running Claude on issues and PRs with the `agent:*` labels or `@claude` in GitHub Actions: see `docs/agents/agent-actions.md`.
