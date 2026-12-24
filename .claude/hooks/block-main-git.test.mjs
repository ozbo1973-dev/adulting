import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const FEATURE_BRANCH = "feature/60-git-guardrails";
const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), "block-main-git.mjs");

/** @param {string} stdin @param {string} [cwd] Where the hook process itself runs. */
function runHook(stdin, cwd = process.cwd()) {
  const result = spawnSync(process.execPath, [HOOK], { input: stdin, encoding: "utf8", cwd });
  return { code: result.status, stderr: result.stderr };
}

/** @param {string} command @param {string} cwd */
function hookInput(command, cwd) {
  return JSON.stringify({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command },
    cwd,
  });
}

describe("block-main-git hook", () => {
  /** @type {string} */
  let repo;
  /** @param {...string} args */
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });

  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), "block-main-git-"));
    git("init", "--initial-branch=main");
    git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "init");
    git("worktree", "add", "-b", "feature/worktree", path.join(repo, "wt"));
  });

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("blocks a commit with exit 2 and the protected-branch message while main is checked out", () => {
    git("checkout", "-B", "main");
    const { code, stderr } = runHook(hookInput('git commit -m "x"', repo));
    expect(code).toBe(2);
    expect(stderr).toContain("`main` is protected");
  });

  it("allows the same commit on a feature branch", () => {
    git("checkout", "-B", FEATURE_BRANCH);
    expect(runHook(hookInput('git commit -m "x"', repo)).code).toBe(0);
  });

  it("blocks a push to main from a feature branch", () => {
    git("checkout", "-B", FEATURE_BRANCH);
    expect(runHook(hookInput("git push origin HEAD:main", repo)).code).toBe(2);
  });

  it("blocks a commit with exit 2 while develop is checked out", () => {
    git("checkout", "-B", "develop");
    const { code, stderr } = runHook(hookInput('git commit -m "x"', repo));
    expect(code).toBe(2);
    expect(stderr).toContain("`develop` is protected");
  });

  it("allows a commit that `cd`s into a feature-branch worktree while main is checked out in cwd", () => {
    git("checkout", "-B", "main");
    const worktree = path.join(repo, "wt");
    expect(runHook(hookInput(`cd "${worktree}" && git commit -m "x"`, repo)).code).toBe(0);
    expect(runHook(hookInput(`git -C wt commit -m "x"`, repo)).code).toBe(0);
    expect(runHook(hookInput(`cd wt && cd .. && git commit -m "x"`, repo)).code).toBe(2);
  });

  it.runIf(process.platform === "win32")("reads Git Bash's /c/... paths", () => {
    git("checkout", "-B", "main");
    const bashPath = path.join(repo, "wt").replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`).replace(/\\/g, "/");
    expect(runHook(hookInput(`cd "${bashPath}" && git commit -m "x"`, repo)).code).toBe(0);
  });

  it("falls back to its own working directory when the input's cwd doesn't exist", () => {
    git("checkout", "-B", "main");
    const missing = path.join(repo, "no-such-dir");
    expect(runHook(hookInput('git commit -m "x"', missing), repo).code).toBe(2);
  });

  it("allows commands outside a git repository", () => {
    const outside = mkdtempSync(path.join(tmpdir(), "block-main-git-outside-"));
    try {
      expect(runHook(hookInput('git commit -m "x"', outside)).code).toBe(0);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("allows a call with no command", () => {
    expect(runHook(JSON.stringify({ tool_name: "Bash", tool_input: {}, cwd: repo })).code).toBe(0);
  });

  it("allows unparseable input but warns on stderr", () => {
    const { code, stderr } = runHook("not json");
    expect(code).toBe(0);
    expect(stderr).toMatch(/block-main-git: .*could not parse/i);
  });
});
