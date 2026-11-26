// Lints the files changed since the branch left main (or the ref given as the first argument),
// plus uncommitted and untracked ones. Usage: pnpm lint:changed [base-ref]
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ESLint } from "eslint";

const base = process.argv[2] ?? "main";
/** @param {...string} args */
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);

const mergeBase = git("merge-base", base, "HEAD")[0];
const files = [
  ...new Set([
    ...git("diff", "--name-only", "--diff-filter=ACMR", mergeBase),
    ...git("ls-files", "--others", "--exclude-standard"),
  ]),
].filter((file) => /\.(c|m)?(j|t)sx?$/.test(file) && existsSync(file));

if (files.length === 0) {
  console.log(`lint:changed: no JS/TS files changed since ${base}.`);
  process.exit(0);
}

const eslint = new ESLint({ cache: true, cacheStrategy: "content", warnIgnored: false });
const results = await eslint.lintFiles(files);
const formatter = await eslint.loadFormatter("stylish");
const output = await formatter.format(results);
if (output) console.log(output);
const errors = results.reduce((sum, r) => sum + r.errorCount, 0);
const warnings = results.reduce((sum, r) => sum + r.warningCount, 0);
console.log(`lint:changed: ${files.length} files, ${errors} errors, ${warnings} warnings.`);
process.exit(errors > 0 || warnings > 0 ? 1 : 0);
