#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash: blocks agent commits and pushes to `main` and `develop` (issue #60).
// Reads the hook JSON from stdin; exits 2 with a message on stderr to block, 0 to allow.
// Node standard library only, so it runs anywhere the repo does (no jq).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { checkGitCommand } from "./git-guard.mjs";

/** @param {string} cwd @returns {string | null} The checked-out branch, or null if detached or not a repo. */
function currentBranch(cwd) {
  try {
    const out = execFileSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out.trim() || null;
  } catch {
    return null;
  }
}

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch (error) {
  // Blocking here would block every Bash call, so allow, but say so.
  process.stderr.write(`block-main-git: could not parse hook input, allowing the command: ${error}\n`);
  process.exit(0);
}

const command = input?.tool_input?.command;
if (typeof command !== "string" || !command.includes("git")) process.exit(0);

// An unusable cwd must not read as "not a repo" and silently allow everything.
const cwd = typeof input.cwd === "string" && input.cwd && existsSync(input.cwd) ? input.cwd : process.cwd();

/** @param {string} dir A path as the shell sees it: `~/x`, or Git Bash's `/c/Users/...` on Windows. */
function nativePath(dir) {
  if (dir === "~" || dir.startsWith("~/")) return path.join(homedir(), dir.slice(1));
  const drive = process.platform === "win32" ? /^\/([a-zA-Z])(?=\/|$)/.exec(dir) : null;
  return drive ? `${drive[1]}:${dir.slice(2) || "/"}` : dir;
}

/** @param {string[]} dirs Each `cd` and `git -C` target, in order. A path that doesn't exist falls back to cwd. */
function branchAt(dirs) {
  const dir = dirs.reduce((from, next) => path.resolve(from, nativePath(next)), cwd);
  return currentBranch(existsSync(dir) ? dir : cwd);
}

const result = checkGitCommand(command, branchAt);
if (result.block) {
  process.stderr.write(`${result.reason}\n`);
  process.exit(2);
}
process.exit(0);
