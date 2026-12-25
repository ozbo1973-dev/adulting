# TASK

Review the code changes on branch `{{BRANCH}}` with the code-review skill, then apply its findings: the step of the implement skill (`.claude/skills/implement/SKILL.md`) that follows its code-review, run here in a fresh session.

# CONTEXT

## Commits on this branch

!`git log {{TARGET_BRANCH}}..{{BRANCH}} --oneline`

# REVIEW

1. **Review**: call the Skill tool with "code-review", with `{{TARGET_BRANCH}}` as the fixed point. The commits above name the issue (`#<n>`) it takes as the spec. Number the findings within each axis (Standards 1, 2, …; Spec 1, 2, …).

2. **Fix**: fix every finding on this branch. A finding that is wrong, or that a documented standard in this repo overrides, you leave unfixed, and say why in the commit message. For a fix that changes behaviour, call the Skill tool with "tdd": the finding is the agreed seam.

# EXECUTION

If you made fixes:

1. Run these from the repo root to ensure nothing is broken: `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm lint:changed`, and `pnpm vitest run <test files>` for the test files the branch adds or changes. Do not run the full suite or the e2e suite; CI runs both.
2. Commit with a message starting `RALPH: review fixes for #<n>` that lists each finding, and whether you fixed it or why not.

If the review has no findings, leave the branch as it is.

Once complete, output <promise>COMPLETE</promise>.
