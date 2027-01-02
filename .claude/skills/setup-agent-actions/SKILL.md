---
name: setup-agent-actions
description: "Set up label-driven Claude agents in GitHub Actions on a repo: implement, review, fix and @claude, working off a protected develop branch."
disable-model-invocation: true
---

Sets up, on a GitHub repo, the agent workflow `ozbo1973-dev/adulting` runs:

- `agent:implement` on an issue: `/implement` on `agent/<n>`, PR into `develop`, or into `spec/<parent>` for a ticket of a `parent-spec`
- review then fix: `/code-review` posts a report, and a fix job applies its findings
- `agent:review` / `agent:fix` on a PR, and `@claude` in a PR comment, to run those again or steer them
- merging closes the ticket
- `main` is reached only by a PR from `develop`

The **reference implementation** is six files in that repo:

- `.github/workflows/agent.yml`
- `.github/actions/agent-setup/action.yml`
- `.github/actions/agent-report/action.yml`
- `.github/actions/agent-report/report.mjs`, which that action runs
- `.github/actions/agent-pr-state/action.yml`, which sets a PR's run state: labels and the draft lock
- `docs/agents/agent-actions.md`, the user guide: running a single issue or a spec, releasing, syncing `develop`, and re-labelling

Copy and adapt them; don't rewrite them from memory. In that repo, read them from disk. Elsewhere, fetch each with `gh api repos/ozbo1973-dev/adulting/contents/<path> --jq .content | base64 -d`.

Every guard in them exists because of a failure. Before you change or drop one, read [GOTCHAS.md](GOTCHAS.md).

## 1. Survey the repo

Done when you can name each of these:

- **Repo:** `owner/repo`, its visibility, and that its default branch is `main`.
- **Your access:** that `gh auth status` belongs to a repo admin. Rulesets need one.
- **Toolchain:** runtime, version and package manager.
- **Checks:** the typecheck, lint, unit test and e2e commands.
- **CI:** the workflow's job names (they become required checks), plus the services and env vars its test jobs set up, such as a database.
- **Skills:** `implement`, `code-review` and `tdd` are in `.claude/skills/`. If any is missing, stop and tell the user: the prompts drive those skills and have nothing to fall back on.
- **Branches:** whether `develop` exists already.
- **Git hook:** any Claude hook that guards git, such as `.claude/hooks/git-guard.mjs`.

## 2. Adapt the files

On a branch from `origin/main`, copy the six files and change only what the survey says differs:

- **agent-setup:** runtime, package manager, install command, and the e2e browser install.
- **agent-report:** in `report.mjs`, `SCRIPTS`, `BINARIES` and the package manager's subcommands. Add only fixed words, never anything that could be a secret.
- **agent.yml:**
  - the workflow `env` block and each job's `services`, copied from CI
  - the check commands in the fix prompt and in the `@claude` job's `--append-system-prompt`
  - `Bash(pnpm:*)` in each `--allowedTools`
  - the `owner/repo` in `uses: …/agent-report@main` and `uses: …/agent-pr-state@main`
  - `--model`: the latest Opus
  - the header comment's pointer to the user guide, if the guide's path changes
- **The user guide:**
  - put it in the repo's agent docs folder, or `docs/agents/` if there is none
  - change `owner/repo` in its sync command, and its CI check names
  - point to it from `AGENTS.md` or `CLAUDE.md`, in the same style as the file's other pointers
  - copy the `## Deferred` line from this repo's `AGENTS.md` next to that pointer: local `/pr` and `/implement-spec` runs never read the workflow prompt
- **Everything else stays as it is:** triggers, label names, `restrict_untrusted_prs`, the fork checks, the re-label check, the posted-review check, and job-level concurrency.

Done when both checks pass:

- each YAML file passes `npx -y yaml@2 valid < <file>`
- `grep -n "adulting\|pnpm\|postgres" <files>` matches only what this repo really uses

If the repo has a git hook that protects `main`, extend it to protect `develop` too, as `PROTECTED` does in `.claude/hooks/git-guard.mjs`, and run its tests. If it has none, offer the `git-guardrails-claude-code` skill.

## 3. Land it on `main`

Commit, push, and open a PR into `main`, using the `pr` skill for the body. The user merges it. Issue and comment events run the workflow file from `main`, so nothing fires until then.

## 4. Configure the repo

Show the user each command before running it. `R` is `owner/repo`.

```bash
# Labels (--force updates existing ones)
gh label create agent:implement --color 1d76db --description "Claude implements this issue" --force -R $R
gh label create agent:review    --color 5319e7 --description "Claude reviews this PR, then fixes its findings" --force -R $R
gh label create agent:fix       --color d93f0b --description "Claude applies this PR's latest review" --force -R $R
gh label create parent-spec     --description "A spec whose sub-issues are its tickets" --force -R $R
gh label create agent:running   --color fbca04 --description "An agent run is in progress; leave this alone" --force -R $R
gh label create human:review    --color 0e8a16 --description "The agent run succeeded; the maintainer's turn" --force -R $R
gh label create agent:error     --color b60205 --description "The agent run failed; see the linked run" --force -R $R

# develop, only if it doesn't exist
gh api repos/$R/git/refs -f ref=refs/heads/develop -f sha="$(gh api repos/$R/branches/main --jq .commit.sha)"
```

Next come two rulesets. Both block deleting the branch and force-pushing to it, and both require a PR and passing CI to change it:

- **"protect main"** has no bypass, so even the user goes through a PR from `develop`.
- **"protect develop"** has a bypass for the repo admin role (`actor_id` 5). The user needs it to sync `develop` from `main`.

Check `gh api repos/$R/rulesets --jq '.[].name'` first, and skip any ruleset that already exists. Set `CHECKS` to the CI job names from step 1:

```bash
CHECKS='[{"context":"check"},{"context":"e2e"}]'
ruleset() { # name, branch pattern, bypass actors
  gh api -X POST "repos/$R/rulesets" --input - <<EOF
{"name": "$1", "target": "branch", "enforcement": "active",
 "conditions": {"ref_name": {"include": ["$2"], "exclude": []}},
 "bypass_actors": $3,
 "rules": [
  {"type": "deletion"},
  {"type": "non_fast_forward"},
  {"type": "pull_request", "parameters": {"required_approving_review_count": 0,
    "dismiss_stale_reviews_on_push": false, "require_code_owner_review": false,
    "require_last_push_approval": false, "required_review_thread_resolution": false}},
  {"type": "required_status_checks", "parameters": {"strict_required_status_checks_policy": false,
    "required_status_checks": $CHECKS}}]}
EOF
}
ruleset "protect main"    "~DEFAULT_BRANCH"    '[]'
ruleset "protect develop" "refs/heads/develop" '[{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}]'
```

Then confirm both apply: `gh api repos/$R/rules/branches/main` and `gh api repos/$R/rules/branches/develop` each list all four rule types.

**Only the user can install the Claude GitHub App and add the token.** Either route works:

- In Claude Code, run `/install-github-app` and pick only this repo.
- Install https://github.com/apps/claude, then run `claude setup-token` and `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R $R`.

Never ask for the token, or put it in a file or chat message.

Done when each of these shows what you set up:

- `gh label list -R $R`
- `gh api repos/$R/rulesets`
- `gh secret list -R $R`, which lists `CLAUDE_CODE_OAUTH_TOKEN`

## 5. Smoke test

Ask the user to open a small, clearly specified issue and add `agent:implement` to it. Then follow the run with `gh run list --workflow agent.yml` and `gh run view <id>`.

Done when all of these hold:

- while implement ran, the issue had `agent:running` (`gh issue view <n> --json labels`), and the implement job opened a draft PR into `develop`
- that PR's body has Summary, Evidence naming tests by their `it(...)` titles, Merge Danger, `Closes #<n>` and `## Deferred`, and merging it closes the issue
- during review and fix the PR stayed a draft with `agent:running`, and at the end it was ready with `human:review` and no `agent:running`, `agent:review` or `agent:fix`, and the issue had no `agent:running`
- the review job posted a comment starting with `<!-- agent:code-review -->`
- the fix job either ran, or was skipped because the report's findings line said 0
- adding `agent:review` to that PR again makes it a draft with `agent:running` while the review runs (`gh pr view <n> --json isDraft,labels`), and the finish job leaves it ready as the first run did
- each job summary's agent report shows cost, turns and the tool calls in order, and lists `tdd` under Skills where behaviour changed
- the agent report lists no permission denials, or you have explained each one

## 6. Hand over

Once step 5 passes, give the user the guide's steps in your reply, as written, followed by its path. The guide is where the `develop` sync command lives. The `develop` ruleset blocks you from running it, so make sure the user can see it.
