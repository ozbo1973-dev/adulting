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

- **`agent:implement` on a blocked issue builds on code that lacks its blocker's work.**
  Cause: GitHub records issue dependencies but doesn't stop a label from starting a run.
  Guard: "Check for earlier agent work" looks up the issue's own blockers after the open-PR check and before it moves a branch. With any open, it comments and sets `skip=true`, so the `always()` steps don't treat the refusal as a failure. A failed or unexpected lookup fails the job instead, and the issue gets `agent:error`.

- **The label stays on after a failed run.**
  Guard: an `always()` step removes `agent:implement`, so adding it again is one click.

- **A PR keeps `agent:running`, `agent:review` or `agent:fix` after its run failed or was cancelled.**
  Cause: a failed job skips its later steps, so a job can't reliably clean up after itself.
  Guard: the `finish` job runs with `always()` after implement, review, fix and claude, a cancelled run included, and removes those labels whatever the result. A failure leaves the PR a draft on purpose, with `agent:error`. "Find the PR Claude opened" also runs after a failed Claude step, so a PR opened before a crash is settled too.

- **An issue keeps `agent:running` after implement ended with no PR.**
  Cause: `finish` only settles a PR, so with no PR nothing settles the issue. With a PR, the issue's `agent:running` comes off and the PR's labels show the run.
  Guard: an `always()` step sets the issue to `failed` when no PR was found. Its comment says whether Claude explained its stop when the Claude step succeeded, and that the job failed otherwise. The "PR already open" and open-blocker skips set nothing; only `agent:implement` comes off.

- **Implement ends with no PR and the issue says Claude stopped on purpose, but Claude never said why in this run.**
  Cause: a successful Claude step without a PR only means Claude stopped; a `claude[bot]` comment from an earlier run still sits on the issue.
  Guard: the job notes its start time first, and only `claude[bot]` comments created since then count as the explanation. With none, the comment says Claude finished without saying why. A failed lookup (`pipefail`) gives the plain failure text.

- **A PR is marked ready between review and fix, or shows `human:review` after a run that failed.**
  Cause: each job settling the PR itself sees only its own result.
  Guard: one `finish` job settles the run from every job's result. Failure is any result other than `success`, except fix skipped after a review with 0 findings. It shares the `agent-pr-<n>` concurrency group, so a run queued behind it starts after it.

- **A stuck `agent:running` refuses new runs; remove it by hand, then start the run again.**
  Symptom: every new run on the PR gets the gate's "A run is already working on this PR" reply.
  Cause: a run died without its `finish` (a runner lost mid-run, or `finish` itself failing), so its `agent:running` stayed on. Nothing checks the Actions API to clear it.
  Guard: the `gate` job refuses a run on a PR that already has `agent:running` and changes nothing else, so the run working settles the PR. The label check and the lock are separate steps, so two runs started at almost the same moment can both pass; start one run per PR at a time.
  Fix: check the linked runs. If none is in progress, remove `agent:running` from the PR, then add the label or comment `@claude` again.

- **A plain comment cancels a queued agent run.**
  Cause: workflow-level concurrency.
  Guard: concurrency is set per job (`agent-issue-<n>`, `agent-pr-<n>`).

- **Syncing `develop` with `git push origin origin/main:develop` is rejected as non-fast-forward.**
  Cause: the release PR was squash-merged, or a PR landed on `develop` after the release merged, so `develop` has commits `main` doesn't.
  Guard: releases merge with a merge commit, then `develop` fast-forwards. If `develop` moved in between, merge with the `gh api …/merges` command in the user guide.
