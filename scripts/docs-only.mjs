// Prints `docs_only=true` when every file a PR changes is documentation or agent files, else `docs_only=false`,
// so CI can skip the tests. Exits non-zero without an answer when it can't tell, which CI treats as "run everything".
// Expects the PR's merge commit to be checked out with its parents (fetch-depth: 2), and its base in GITHUB_BASE_REF,
// which Actions sets. Usage: GITHUB_BASE_REF=develop node scripts/docs-only.mjs
import { execFileSync } from "node:child_process";

/** @param {...string} args */
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

/**
 * The Claude hooks and the `agent-report` action are code with unit tests, so they don't count as agent files. CI runs
 * neither the agent workflow nor the other `agent-*` actions (actionlint checks the workflow on every PR): don't make it
 * run one without changing this rule, and leave out any that gets unit tests.
 * @param {string} file
 */
const isDocsOrAgentFile = (file) =>
  file.endsWith(".md") ||
  (/^(docs|\.claude|\.agents)\//.test(file) && !file.startsWith(".claude/hooks/")) ||
  file === ".github/workflows/agent.yml" ||
  /^\.github\/actions\/agent-(?!report\/)[^/]+\//.test(file);

// Changing a PR's base starts no CI run, so a docs-only PR stacked on an application branch would keep its green checks
// when moved to develop, where its diff can include that application code. Its tests have to run while it's stacked.
const isStacked = !["develop", "main"].includes(process.env.GITHUB_BASE_REF ?? "");

// Only a merge commit has a second parent. On any other commit, HEAD^1 is just the previous push, not the PR's base.
git("rev-parse", "--verify", "HEAD^2");

// --no-renames lists a moved file's old path too, so moving application code into docs counts as changing it.
const files = git("diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD").split("\0").filter(Boolean);

console.log(`docs_only=${!isStacked && files.length > 0 && files.every(isDocsOrAgentFile)}`);
