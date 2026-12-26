# Gotchas

Why each guard in `agent.yml` exists. Each entry gives the symptom you see, its cause, and the guard that handles it. Before you remove or change a guard, find its entry here.

## GitHub events

- **Run ends in `startup_failure`: "GitHub restricts `pull_request_target` on public repositories by default".**
  Cause: GitHub blocks that event unless an Actions policy allows it.
  Guard: PR label events use `pull_request`.

- **The review "succeeds" but logs "Skipping action due to workflow validation".**
  Cause: a `pull_request` run takes `agent.yml` from the PR's merge ref. GitHub doesn't rebuild that ref when the base branch moves, and claude-code-action refuses to run when the copy differs from the one on `main`.
  Fix: run `gh pr update-branch <n>`, then add the label again.

- **A label or push made by a job starts nothing.**
  Cause: events created with `GITHUB_TOKEN` don't trigger workflows.
  Guard: implement → review → fix are chained with `needs`. The `agent:review` label that the implement job adds only shows the PR's state.

- **Merging an agent PR leaves its issue open.**
  Cause: `Closes #n` only works for PRs into the default branch.
  Guard: the `close-ticket` job.

- **Comment events always run the workflow from `main`, with secrets.**
  Guard: the `@claude` job checks that the commenter is a collaborator and that the PR comes from this repo, before it installs anything.

## claude-code-action

- **`pnpm` and `git` are denied with "not confirmed to have write access".**
  Cause: agent PRs are authored by the Claude app, and the action can't confirm its access.
  Guard: `restrict_untrusted_prs: "false"` on every PR job. The fork checks are what keep this safe.

- **The job is green but posted nothing.**
  Cause: Claude can finish "successfully" without doing the last step.
  Guard: "Check the review was posted". Copy that pattern to any job whose result is a comment.

- **You can't tell which skills or tools ran.**
  Cause: tool calls are hidden unless `show_full_output` is on, and turning it on prints everything the session read into public logs.
  Guard: the `agent-report` action summarises the execution file instead. It's used from `@main` because jobs check out PR branches that may be older than the action.

- **Broad `Bash(pnpm:*)` rules are ignored.**
  Cause: auto permission mode ignores broad Bash allow rules.
  Guard: run with `--permission-mode acceptEdits` plus `--allowedTools`.

- **Claude can't read a file the job saved in the runner's temp directory.**
  Cause: that directory is outside the checkout.
  Guard: `--add-dir ${{ runner.temp }}`.

- **`/implement` can't be called through the Skill tool.**
  Cause: the skill is `disable-model-invocation: true`.
  Guard: the implement prompt starts with the slash command `/implement #<n>`.

## Shell

- **A branch name ends up as JSON, e.g. `spec/{"message":"Not Found"…}`.**
  Cause: `gh api` prints a 404's body to stdout without applying `--jq`.
  Guard: only use the output after checking its shape (`^[0-9]+$`, a 40-character SHA). Exit codes and `|| true` don't catch it.

## Re-running and branches

- **Adding `agent:implement` again fails to push, or redoes work that is already open.**
  Guard: "Check for earlier agent work".
  - If the PR is still open, the job comments and stops.
  - If `agent/<n>` is left over with no open PR, it's moved to `agent-old/<n>-<run id>` and the job starts fresh.

- **The label stays on after a failed run.**
  Guard: an `always()` step removes `agent:implement`, so adding it again is one click.

- **A plain comment cancels a queued agent run.**
  Cause: workflow-level concurrency.
  Guard: concurrency is set per job (`agent-issue-<n>`, `agent-pr-<n>`).

- **Syncing `develop` with `git push origin origin/main:develop` is rejected as non-fast-forward.**
  Cause: the release PR was squash-merged, or a PR landed on `develop` after the release merged, so `develop` has commits `main` doesn't.
  Guard: releases merge with a merge commit, then `develop` fast-forwards. If `develop` moved in between, merge with the `gh api …/merges` command in the user guide.
