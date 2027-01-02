import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "docs-only.mjs");

describe("docs-only", () => {
  /** @type {string} */
  let repo;
  /** @param {...string} args */
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
      cwd: repo,
      stdio: "pipe",
    });

  /** Appends to each file, so one that already exists counts as changed. @param {...string} files */
  const commit = (...files) => {
    for (const file of files) {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), `${file}\n`, { flag: "a" });
    }
    git("add", "-A");
    git("commit", "-m", "change");
  };

  /** Checks out the merge of the PR into its base, as Actions does for a pull_request run. */
  const mergePr = () => {
    git("checkout", "--detach", "main");
    git("merge", "--no-ff", "-m", "merge", "pr");
  };

  /** @param {string} [baseRef] The branch the PR merges into, which Actions passes as GITHUB_BASE_REF. */
  const run = (baseRef = "develop") => {
    const env = { ...process.env, GITHUB_BASE_REF: baseRef };
    const { status, stdout } = spawnSync(process.execPath, [SCRIPT], { cwd: repo, encoding: "utf8", env });
    return { code: status, stdout: stdout.trim() };
  };

  beforeEach(() => {
    repo = mkdtempSync(path.join(tmpdir(), "docs-only-"));
    git("init", "--initial-branch=main");
    commit("README.md", "docs/guide.md", "apps/web/src/page.tsx");
    git("checkout", "-b", "pr");
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it.each([
    "README.md",
    "apps/web/AGENTS.md",
    "docs/images/flow.png",
    "docs/résumé notes.txt",
    ".claude/skills/pr/run.sh",
    ".agents/skills/pr/SKILL.md",
    ".github/workflows/agent.yml",
    ".github/actions/agent-setup/action.yml",
    ".github/actions/agent-report/README.md",
  ])("is true when a PR changes only %s", (file) => {
    commit(file);
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=true" });
  });

  it.each([
    "apps/web/src/page.tsx",
    "apps/web/src/docs/page.tsx",
    "docs.config.ts",
    ".github/workflows/ci.yml",
    "package.json",
    "pnpm-lock.yaml",
    "packages/database/migrations/0001_init.sql",
    "scripts/docs-only.test.mjs",
    ".claude/hooks/git-guard.mjs",
    ".claude/hooks/git-guard.test.mjs",
  ])("is false when a PR changes %s alongside docs", (file) => {
    commit("docs/guide.md", file);
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it.each([
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
    ".github/workflows/agent.yaml",
    ".github/workflows/agent-review.yml",
    ".github/workflows/agent.yml.bak",
    "apps/web/.github/workflows/agent.yml",
    ".github/actions/setup/action.yml",
    ".github/actions/agent/action.yml",
    ".github/actions/setup-agent/action.yml",
    ".github/actions/agent-setup.yml",
    ".github/actions/agent-report/report.mjs",
    ".github/actions/agent-report/action.yml",
  ])("is false when a PR changes %s, alone or alongside agent files", (file) => {
    commit(file);
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });

    git("checkout", "pr");
    commit(".github/workflows/agent.yml", ".github/actions/agent-setup/action.yml");
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it("is true for a docs-only PR into main", () => {
    commit("docs/guide.md");
    mergePr();
    expect(run("main")).toEqual({ code: 0, stdout: "docs_only=true" });
  });

  it.each(["spec/352", ""])("is false for a docs-only PR into another branch (%j)", (baseRef) => {
    commit("docs/guide.md");
    mergePr();
    expect(run(baseRef)).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it("is false when a docs-only push follows an application change", () => {
    commit("apps/web/src/page.tsx");
    commit("docs/guide.md");
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it("is false when an application file is moved into docs", () => {
    git("mv", "apps/web/src/page.tsx", "docs/page.tsx");
    commit();
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it("ignores application changes made on the base since the PR branched", () => {
    commit("docs/guide.md");
    git("checkout", "main");
    commit("apps/web/src/other.tsx");
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=true" });
  });

  it("is false when the PR changes no files", () => {
    git("commit", "--allow-empty", "-m", "empty");
    mergePr();
    expect(run()).toEqual({ code: 0, stdout: "docs_only=false" });
  });

  it("fails without an answer when the checkout isn't a PR's merge commit", () => {
    commit("apps/web/src/page.tsx");
    commit("docs/guide.md");
    const { code, stdout } = run();
    expect(code).not.toBe(0);
    expect(stdout).toBe("");
  });
});
