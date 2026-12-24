import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkGitCommand } from "./git-guard.mjs";

const FEATURE_BRANCH = "feature/60-git-guardrails";

// Pushes with no refspec: they push whichever branch is checked out.
const BRANCH_DEPENDENT_PUSHES = ["git push", "git push origin", "git push -u origin HEAD"];

describe("checkGitCommand", () => {
  it("blocks a commit while main is checked out", () => {
    expect(checkGitCommand('git commit -m "x"', "main").block).toBe(true);
  });

  it.each([
    "git push origin main",
    "git push origin HEAD:main",
    "git push --force origin main",
    "git push -f origin +main",
    "git push origin feature/x:main",
    "git push --force-with-lease origin main",
    "git push origin refs/heads/main",
    "git push origin HEAD:refs/heads/main",
    "git push --all origin",
    "git push --mirror origin",
    "git push origin :main",
    "git push origin --delete main",
    "git push origin heads/main",
  ])("blocks `%s` from any branch", (command) => {
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(true);
  });

  it.each(BRANCH_DEPENDENT_PUSHES)(
    "blocks `%s` while main is checked out",
    (command) => {
      expect(checkGitCommand(command, "main").block).toBe(true);
    },
  );

  it.each(BRANCH_DEPENDENT_PUSHES)(
    "allows `%s` from a feature branch",
    (command) => {
      expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(false);
    },
  );

  it.each([
    "git push -u origin feature/60-git-guardrails",
    "git push --force-with-lease origin feature/60-git-guardrails",
    "git push origin HEAD:feature/60-git-guardrails",
  ])("allows `%s` from main or a feature branch", (command) => {
    expect(checkGitCommand(command, "main").block).toBe(false);
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(false);
  });

  describe("protects develop as it does main", () => {
    it("blocks a commit while develop is checked out", () => {
      expect(checkGitCommand('git commit -m "x"', "develop").block).toBe(true);
    });

    it.each([
      "git push origin develop",
      "git push origin HEAD:develop",
      "git push -f origin +develop",
      "git push origin refs/heads/develop",
      "git push origin --delete develop",
    ])("blocks `%s` from any branch", (command) => {
      expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(true);
    });

    it.each(BRANCH_DEPENDENT_PUSHES)("blocks `%s` while develop is checked out", (command) => {
      expect(checkGitCommand(command, "develop").block).toBe(true);
    });

    it("allows pushing a feature branch while develop is checked out", () => {
      expect(checkGitCommand("git push -u origin feature/60-git-guardrails", "develop").block).toBe(false);
    });

    it("names develop in the message", () => {
      const { reason } = checkGitCommand("git push origin develop", FEATURE_BRANCH);
      expect(reason).toContain("`develop` is protected");
    });
  });

  it("allows a commit on a feature branch", () => {
    expect(checkGitCommand('git commit -m "x"', FEATURE_BRANCH).block).toBe(false);
  });

  it.each([
    'git add . && git commit -m "x"',
    'pnpm test; git commit -am "x"',
    "git status\ngit commit --amend --no-edit",
    'git checkout -b feature/x && git commit -m "x"',
    'cd apps/web && git -C ../.. commit -m "x"',
    'git -c user.name=me --no-pager commit -m "x"',
    'GIT_AUTHOR_NAME=me git commit -m "x"',
    '(git commit -m "x")',
    "git log | git push",
    'bash -c "git commit -m x"',
    "sh -c 'git add . && git commit -m x'",
    "eval git commit -m x",
    "sudo git commit -m x",
    "command git commit -m x",
    "env GIT_TRACE=1 git commit -m x",
    "time git commit -m x",
  ])("blocks a commit or push hidden in `%s` while main is checked out", (command) => {
    expect(checkGitCommand(command, "main").block).toBe(true);
  });

  it.each([
    "git fetch && git push origin main",
    "git -C some/dir push origin HEAD:main",
    "git --git-dir=.git push --force origin main",
    'bash -c "git push origin main"',
    "eval 'git push origin main'",
  ])("blocks a push to main hidden in `%s` from any branch", (command) => {
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(true);
  });

  it.each([
    'git commit -m "fix: stop git push origin main && friends"',
    "git push -u origin feature/x && echo 'git push origin main'",
  ])("ignores git commands quoted inside arguments: `%s`", (command) => {
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(false);
  });

  it.each([
    "gh pr create --body-file - <<'EOF'\nThe hook's `cwd` matters.\n  git push origin main\nit's fine\nEOF",
    'cat > notes.md <<EOF\ngit commit -m "x" && git push --force origin main\nEOF',
    "cat <<-END\n\tgit push origin main\n\tEND",
  ])("treats heredoc bodies as text, not commands: `%s`", (command) => {
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(false);
  });

  it("still checks the commands after a heredoc ends", () => {
    const command = "cat > notes.md <<'EOF'\nhello\nEOF\ngit push origin main";
    expect(checkGitCommand(command, FEATURE_BRANCH).block).toBe(true);
  });

  it("checks the command that starts the heredoc", () => {
    expect(checkGitCommand("git commit -F - <<'EOF'\nmessage\nEOF", "main").block).toBe(true);
  });

  it.each([
    "git reset --hard",
    "git clean -fd",
    "git branch -D x",
    "git checkout .",
    "git restore .",
    "git status",
    "git log --oneline main",
    "git merge main",
    "git -C some/dir status",
    "pnpm test",
    "echo main",
    'bash -c "pnpm test"',
    "bash scripts/deploy.sh -c main",
    "",
  ])("allows `%s` while main is checked out", (command) => {
    expect(checkGitCommand(command, "main").block).toBe(false);
  });

  describe("judges the branch where the command runs", () => {
    // The hook's cwd /repo has main checked out; the worktree /repo/wt has a feature branch.
    /** @param {string[]} dirs */
    const branchAt = (dirs) => {
      const dir = path.posix.resolve("/repo", ...dirs);
      if (dir === "/repo/wt" || dir.startsWith("/repo/wt/")) return FEATURE_BRANCH;
      return dir.startsWith("/repo") ? "main" : null;
    };

    it.each([
      'cd /repo/wt && git commit -m "x"',
      'cd "/repo/wt" && git add . && git commit -m "x"',
      'cd wt; git commit -m "x"',
      'cd wt/apps && cd web && git commit -m "x"',
      'git -C wt commit -m "x"',
      'git -C /repo -C wt commit -m "x"',
      "cd wt && git push",
      'bash -c "cd wt && git commit -m x"',
    ])("allows `%s` from main's checkout", (command) => {
      expect(checkGitCommand(command, branchAt).block).toBe(false);
    });

    it.each([
      'cd wt && cd .. && git commit -m "x"',
      'cd wt && git -C .. commit -m "x"',
      'cd wt && git commit -m "x" && cd .. && git push',
      'cd wt && cd - && git commit -m "x"',
      'cd "$WORKTREE" && git commit -m "x"',
      "cd wt && git push origin HEAD:main",
    ])("blocks `%s`, which commits or pushes on main", (command) => {
      expect(checkGitCommand(command, branchAt).block).toBe(true);
    });

    it("keeps a Windows path's backslashes inside double quotes", () => {
      /** @type {string[][]} */
      const seen = [];
      checkGitCommand('cd "C:\\Users\\me\\wt" && git commit -m "x"', (dirs) => (seen.push(dirs), null));
      expect(seen).toEqual([["C:\\Users\\me\\wt"]]);
    });
  });

  it("explains how to fix a blocked command", () => {
    const { reason } = checkGitCommand('git commit -m "x"', "main");
    expect(reason).toContain("`main` is protected");
    expect(reason).toContain("feature/<issue#>-<slug>");
    expect(reason).toContain("separate command");
  });
});
