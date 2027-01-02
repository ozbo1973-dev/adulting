# Running agents with labels

This guide covers the Claude agents in GitHub Actions that run when you add a label or mention `@claude`. `.github/workflows/agent.yml` defines the jobs. Agent work starts from `develop` and goes into `develop`. Only a PR from `develop` changes `main`.

## One issue (no parent spec)

1. **Check the issue is ready.** It needs a clear description and acceptance criteria. If it's a sub-issue of a `parent-spec`, follow the spec steps below instead.
2. **Add `agent:implement` to the issue.** If GitHub lists an open blocker for it, [nothing starts](#when-an-issue-is-blocked). Otherwise these jobs run one after another without you:
   - **implement:** the issue gets `agent:running` and loses any `human:review` or `agent:error`. The job creates `agent/<n>` from `develop` and runs `/implement`, which explores the code and builds with `tdd`. It runs the full checks, then opens a draft PR into `develop`. It writes the PR body with the `/pr` skill: a Summary, Evidence naming each test (by its `it(...)` title) that failed before the change and passes after, since CI can't take screenshots, and Merge Danger. After those come `Closes #<n>` and a `## Deferred` section listing work left for a later issue. The PR gets `agent:running` and `agent:review`, and the issue loses `agent:running`.
   - **review:** runs `/code-review` in a fresh session and posts a report with numbered Standards and Spec findings.
   - **fix:** runs only if the report has findings marked `Change: yes`. It applies those and leaves the ones marked `Change: no`, using `tdd` for behaviour changes, runs the checks, pushes, and comments on each finding it was to change, leaving the PR body as implement wrote it. It's skipped when the report counts 0 findings.
   - **finish:** settles the PR once, after the whole chain. On success, a review with 0 findings included, the PR is marked ready with only `human:review`. On failure it stays a draft with `agent:error`, as in [What the labels on a PR mean](#what-the-labels-on-a-pr-mean).
   - At the end of every run, `agent:implement` is removed from the issue.

   If implement ends without a PR, the issue gets `agent:error` and one of these comments, each with a link to the run:
   - **"Claude stopped on purpose without opening a PR; its comment above says why. Clarify the issue, then add `agent:implement` again."** The issue was unclear, or the agent got blocked, and it commented on the issue during this run. Comments from earlier runs don't count.
   - **"Claude finished without opening a PR or saying why. See the run:"** The agent finished without a PR and left no comment during this run. Read the run's log.
   - **"The agent run failed in the `implement` job:"** The job failed before opening a PR, or couldn't check the issue's comments.

   Whichever it is, add `agent:implement` again once it's fixed.

3. **Wait for `human:review` on the PR, then check it.** Read the review and the fix summary, and make sure CI (`check`, `e2e`) is green; `e2e` shows as skipped on a PR that changes only docs or agent files. Each job's summary page has an **agent report**: its cost and turns, the skills and subagents it used, its tool calls in order, and any that were denied. The repo is public, so a Bash command shows only its programs and subcommands, such as `git push`; one that isn't listed in `report.mjs` shows as `(other)`.
4. **Adjust it if you need to:**
   - **A targeted change:** comment `@claude …` on the PR, for example `@claude revert the fix for Standards 2, it was right before`. It replies in a comment and leaves the PR body alone.
   - **A fresh review of the fixed code:** remove `agent:review` from the PR and add it again. It reviews the code, then fixes anything new it finds.
   - **Apply the latest report again:** add `agent:fix`.
   - **By hand:** `git switch agent/<n>`, then commit and push.
5. **Merge into `develop`.** The `close-ticket` job closes the issue.

## What the labels on a PR mean

Runs started by `agent:implement` on an issue, `agent:review` or `agent:fix` on a PR, or an `@claude` comment show their state with labels on the PR:

| Label           | Meaning                                                                | The PR is |
| --------------- | ---------------------------------------------------------------------- | --------- |
| `agent:running` | A run is working on the PR. Leave it alone.                            | a draft   |
| `human:review`  | The run succeeded, including a review with 0 findings. It's your turn. | ready     |
| `agent:error`   | The run failed. Its comment names the job and links the run.           | a draft   |

- **Before a run starts,** a `gate` job checks the PR. A PR from a fork gets the reply "Agent runs only work on this repository's branches." (only for `@claude` in a PR comment: a label or an inline review comment on a fork PR gets a read-only token, so there the reply is a warning in the run's log) and the run stops there: its draft state and labels stay as they are, and no failure comment is posted. A PR that already has `agent:running` gets the reply "A run is already working on this PR: <link>. If no run is in progress, remove `agent:running` and try again." and the run stops the same way: the run already working keeps its lock and settles the PR as normal. Every other PR is locked as below. If the gate can't read the PR at all (`gh pr view` fails), it comments "The agent run failed in the `gate` job: <run link>" and the run stops; since nothing was locked, the labels and draft state stay as they are. If that comment fails too, it's a warning in the run's log. Runs from `agent:implement` skip the gate, since implement opens and locks the PR itself.
- **When a run starts,** the PR becomes a draft (implement opens it as one), so nobody can merge it mid-run, the admin included. It gets `agent:running`, and any `human:review` or `agent:error` from an earlier run comes off.
- **When the run ends,** the `finish` job removes `agent:running`, `agent:review` and `agent:fix`, then adds `human:review` or `agent:error`. A failed step, a timeout, a cancelled run, or a review that posted nothing all count as failures.
- **If `agent:running` is stuck,** a run died before its `finish` and every new run is refused. Open the linked runs; if none is in progress, remove `agent:running` from the PR by hand, then add the label again or comment `@claude …`.
- **After `agent:error`,** read the linked run, then add the label again or comment `@claude …`. Marking the PR ready by hand lets you merge it as it is.
- **Merging or closing the PR** removes `human:review` and `agent:error`.

Filter for PRs waiting on you with `label:human:review`.

## A spec (a `parent-spec` issue with sub-issues)

1. **Work out the ticket order** from the dependencies between tickets.
2. **Add `agent:implement` to the first ticket.** On the first ticket, the job creates `spec/<parent>` from `develop`. The ticket shows `agent:running` while implement works. Its PR opens as a draft into `spec/<parent>`, and review and fix run on it automatically. The labels change as for one issue.
3. **Once the PR has `human:review`, check it and merge it into `spec/<parent>`**, as in steps 3–5 above. A ticket or PR with `agent:error` needs you first. `close-ticket` closes the ticket.
4. **Label the next ticket once the tickets it depends on have merged**, so it builds on their code. A ticket labelled while one of its blockers is open [is refused](#when-an-issue-is-blocked). Tickets that don't depend on each other can be labelled at the same time.
5. **Open a PR from `spec/<parent>` into `develop`** once every ticket has merged. Collect each ticket PR's `## Deferred` section into one `needs-triage` issue, and link it from the spec PR. To review the whole spec, add `agent:review`. It reviews the spec, then fixes what it finds.
6. **Merge into `develop`, then close the parent spec issue by hand.**

## Releasing and keeping `develop` in sync

- **To release:** open a PR from `develop` into `main`, and once CI is green merge it with **Create a merge commit** (`gh pr merge <n> --merge`), not squash. A squash gives `main` copies of `develop`'s commits, so `develop` never syncs cleanly again.
- **After anything merges into `main`, sync `develop`.** The `develop` ruleset only lets the repo admin do this directly. Fast-forward it:
  ```
  git fetch origin && git push origin origin/main:develop
  ```
  If that's rejected as non-fast-forward, `develop` has commits `main` doesn't (a PR landed on `develop` in between, or a workflow change was squash-merged into `main`). Merge instead:
  ```
  gh api repos/ozbo1973-dev/adulting/merges -f base=develop -f head=main -f commit_message="Merge main into develop"
  ```
- **After `agent.yml` changes, update any open agent PR before you label it:** `gh pr update-branch <n>`. Skip it and the label's job can go green without doing anything, because a PR runs the workflow file from its merge ref, which isn't rebuilt when the base branch moves.

## When an issue is blocked

`agent:implement` doesn't start on an issue while any issue in its **Blocked by** list on GitHub is open. The issue gets a comment naming the open blockers and loses `agent:implement`. No other label changes, no branch is touched and Claude doesn't run.

- **To start it:** add `agent:implement` again once every blocker is closed, or remove the dependency if it no longer applies. There is no other override.
- **What counts:** only the issue's own dependencies. Blockers on its parent spec, or written only as text in the issue, aren't checked. A blocker closed for any reason, "not planned" included, no longer blocks.
- **If the lookup fails,** the run stops before Claude starts, and the issue gets `agent:error` and the "The agent run failed in the `implement` job:" comment.
- **With a PR already open for the issue,** you get the "already open" comment described below instead, and blockers aren't checked.

## Adding `agent:implement` again

- **The PR is still open:** nothing is redone and no labels change. The issue gets a comment linking the PR. Use `@claude` or `agent:fix` instead, or close the PR to start over.
- **The last run failed, or its PR was closed:** the old branch is kept as `agent-old/<n>-<run id>`, and the job starts fresh. Delete `agent-old/*` branches whenever you like.
