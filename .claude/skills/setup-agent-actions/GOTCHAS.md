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
  Guard: implement → review → fix are chained with `needs`, and `finish` needs all of them. The labels jobs add (`agent:running`, `agent:review`, `human:review`, `agent:error`) and the draft lock only show state.

- **Merging an agent PR leaves its issue open.**
  Cause: `Closes #n` only works for PRs into the default branch.
  Guard: the `close-ticket` job.

- **PR comments (`issue_comment`) always run the workflow from `main`, with secrets.**
  Inline review comments (`pull_request_review_comment`) don't: like labels, on a fork PR they run the fork's copy of the workflow with a read-only token and no secrets.
  Guard: the `gate` job runs only for a collaborator's comment and refuses a PR from a fork, before any other job starts; the `@claude` job checks the PR's repo again before it installs anything.

## claude-code-action

- **`pnpm` and `git` are denied with "not confirmed to have write access".**
  Cause: agent PRs are authored by the Claude app, and the action can't confirm its access.
  Guard: `restrict_untrusted_prs: "false"` on every PR job. The fork checks (the `gate` job, and the `@claude` job's backstop) are what keep this safe.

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

- **A PR keeps `agent:running`, `agent:review` or `agent:fix` after its run failed or was cancelled.**
  Cause: a failed job skips its later steps, so a job can't reliably clean up after itself.
  Guard: the `finish` job runs with `always()` after implement, review, fix and claude, a cancelled run included, and removes those labels whatever the result. A failure leaves the PR a draft on purpose, with `agent:error`. "Find the PR Claude opened" also runs after a failed Claude step, so a PR opened before a crash is settled too.

- **An issue keeps `agent:running` after implement ended with no PR.**
  Cause: `finish` only settles a PR, so with no PR nothing settles the issue. With a PR, the issue's `agent:running` comes off and the PR's labels show the run.
  Guard: an `always()` step sets the issue to `failed` when no PR was found. Its comment says Claude stopped on purpose when the Claude step succeeded, and that the job failed otherwise. The "PR already open" skip sets nothing, so it changes no labels.

- **A PR is marked ready between review and fix, or shows `human:review` after a run that failed.**
  Cause: each job settling the PR itself sees only its own result.
  Guard: one `finish` job settles the run from every job's result. Failure is any result other than `success`, except fix skipped after a review with 0 findings. It shares the `agent-pr-<n>` concurrency group, so a run queued behind it starts after it.

- **A PR stays a draft with `agent:running` after two runs on it overlapped.**
  Cause: a concurrency group holds one pending job, and a newer pending job cancels the older one. A second run's queued job can cancel the first run's pending `finish`, or the reverse.
  Fix: let the runs end, then add `agent:review` or comment `@claude` once more; that run's `finish` settles the PR. Start one run per PR at a time.

- **A PR is ready with `human:review` while a second run is still working on it.**
  Cause: the `gate` job has no concurrency group, so a second run locks the PR at once, while the first run is still going. The first run's `finish` then marks the PR ready, and nothing in the second run locks it again until that run's `finish`.
  Fix: wait for the second run's `finish` before merging. Start one run per PR at a time.

- **A plain comment cancels a queued agent run.**
  Cause: workflow-level concurrency.
  Guard: concurrency is set per job (`agent-issue-<n>`, `agent-pr-<n>`).

- **Syncing `develop` with `git push origin origin/main:develop` is rejected as non-fast-forward.**
  Cause: the release PR was squash-merged, or a PR landed on `develop` after the release merged, so `develop` has commits `main` doesn't.
  Guard: releases merge with a merge commit, then `develop` fast-forwards. If `develop` moved in between, merge with the `gh api …/merges` command in the user guide.
