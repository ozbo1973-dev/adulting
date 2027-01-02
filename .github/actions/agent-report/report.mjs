// Summarises a claude-code-action execution file in the log and the job summary. Run by action.yml.
// The repo is public, so both are too: a tool call is shown only by what identifies it, and a Bash
// command only by words listed here. Built-ins only, as the job may not have installed anything.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const MAX_LENGTH = 120;
// The regexes below can take quadratic time, so a huge input is cut before they run.
const MAX_TEXT = 1_000;
const MAX_COMMAND = 20_000;

const words = (list) => new Set(list.trim().split(/\s+/));

const PROGRAMS = words(`
  [ actionlint awk base64 basename bash cat cd chmod command cp curl cut date diff dirname docker du echo env eval
  exit export false file find gh git grep head jq kill ln ls mkdir mktemp mv mysql node npm npx openssl pnpm printf ps
  psql pwd python python3 read realpath redis-cli rg rm rmdir sed seq set sh shellcheck sleep sort source stat sudo
  tail tar tee test timeout touch tr tree true uniq unzip vercel wc wget which xargs yarn
`);

const SCRIPTS = `
  admin:create branch:done build db:down db:generate db:migrate db:seed db:setup db:up dev format format:check lint
  lint:changed reminders:sweep sandbox:guide start test test:e2e test:watch typecheck
`;
const BINARIES = "actionlint drizzle-kit eslint next playwright prettier tsc tsx vitest";

/** What may follow a program, or a program and its subcommand. */
const SUBCOMMANDS = {
  git: words(`
    add apply blame branch cat-file check-ignore checkout cherry-pick clean clone commit config describe diff fetch
    grep init log ls-files ls-remote ls-tree merge merge-base mv pull push rebase reflog remote reset restore
    rev-list rev-parse revert rm show show-ref stash status switch symbolic-ref tag update-ref worktree
  `),
  gh: words("api auth issue label pr release repo run secret variable workflow"),
  "gh auth": words("login status token"),
  "gh issue": words("close comment create edit list reopen view"),
  "gh label": words("create delete edit list"),
  "gh pr": words("checkout checks close comment create diff edit list merge ready reopen review update-branch view"),
  "gh release": words("create delete edit list view"),
  "gh repo": words("clone create edit list view"),
  "gh run": words("cancel list rerun view watch"),
  "gh secret": words("delete list set"),
  "gh variable": words("delete get list set"),
  "gh workflow": words("disable enable list run view"),
  pnpm: words(`add audit dlx exec install list outdated remove run update why ${SCRIPTS} ${BINARIES}`),
  "pnpm exec": words(BINARIES),
  "pnpm run": words(SCRIPTS),
  npm: words("audit ci config exec install publish run test view"),
  npx: words(BINARIES),
  vercel: words("deploy env link logs pull"),
  "vercel env": words("add ls pull rm update"),
};

const FLAGS_WITH_VALUE = words("-C -c -R --repo --filter -F --dir --git-dir --work-tree");

// These come before a command, or make up a whole part of a loop or a condition.
const KEYWORDS = words("! { } case do done elif else esac fi for if select then time until while");

// A heredoc's opener, the rest of its line, and its body up to the delimiter or the end. `1<<n` is a shift.
const HEREDOC = /(?<![<\d])<<-?[ \t]*(["']?)([\w-]+)\1(.*)\n[\s\S]*?(?:(?<=\n)\t*\2(?![^\n])|$)/g;
// An escape, a comment or a quoted string. A quote that never closes runs to the end.
const OPAQUE = /\\[\s\S]|(?<!\S)#.*|"(?:\\[\s\S]?|[^"\\])*(?:"|$)|'[^']*(?:'|$)/g;
const REDIRECT = /&?\d*[<>]+&?\d*/g;

/** Every word returned comes from the lists above, so misreading the shell can't publish an argument. */
function commandNames(command) {
  const parts = String(command ?? "")
    .slice(0, MAX_COMMAND)
    .replace(/\r\n?/g, "\n")
    .replace(HEREDOC, "$3")
    .replace(OPAQUE, (match) => (match === "\\\n" || match.startsWith("#") ? " " : "_"))
    .replace(REDIRECT, " ")
    .split(/[;&|\n()`]+/);

  return parts.flatMap((part) => {
    const rest = part.trim().split(/\s+/);
    if (/^(?:for|case|select)$/.test(rest[0])) return [];
    while (rest.length && (KEYWORDS.has(rest[0]) || /^(?:\w+=.*|\$?)$/.test(rest[0]))) rest.shift();
    if (!rest.length) return [];

    let name = rest.shift();
    if (!PROGRAMS.has(name)) return ["(other)"];
    while (SUBCOMMANDS[name] && rest.length) {
      const word = rest.shift();
      if (FLAGS_WITH_VALUE.has(word)) rest.shift();
      else if (SUBCOMMANDS[name].has(word)) name += ` ${word}`;
      else if (!word.startsWith("-")) break;
    }
    return [name];
  });
}

const SECRET_NAME = String.raw`[\w-]*(?:token|secret|key|pass|pwd|cookie|signature|credential)[\w-]*`;
// A quote that never closes runs to the end.
const VALUE = String.raw`(?:\$?"(?:\\[\s\S]|[^"\\])*"?|\$?'[^']*'?|\\"[\s\S]*?(?:\\"|$)|\$\([^)]*\)?|(?:\\.|[^\s"'&;|\\])+)`;

/** The first group is what the mask keeps. */
const maskValueAfter = (introducer) => new RegExp(`(${introducer})${VALUE}`, "gi");

// For text other than commands, such as a search pattern or a subagent's description.
const MASKS = [
  // Known token prefixes: GitHub, Anthropic and OpenAI, Stripe, Resend, Vercel, npm, Slack, AWS, Google, JWTs.
  /\b(?:gh[pousr]_|github_pat_|sk-|sk_live_|sk_test_|rk_live_|rk_test_|whsec_|vc[piarck]_|npm_|xox[abprs]-)[\w.-]{10,}/g,
  /\b(?:re_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,
  maskValueAfter(String.raw`\bbearer\s+`),
  // The user or password before a URL's host. A password may hold an unencoded slash.
  /(?<=\b[a-z][\w+.-]*:\/\/)(?:[^\s/"']+|[^\s/"':@]*:[^\s"']+)(?=@)/gi,
  // NAME=value, NAME: value, "name": "value" and ?sig=value.
  maskValueAfter(String.raw`(?:${SECRET_NAME}["']?\s*[=:]|[?&]sig=)\s*`),
];

/** `text` as one line that is safe to publish. Masked before the line is cut, which could split a token. */
function clean(text) {
  let safe = String(text).slice(0, MAX_TEXT);
  for (const mask of MASKS) {
    safe = safe.replace(mask, (_match, kept) => `${typeof kept === "string" ? kept : ""}***`);
  }
  return (
    safe
      .replace(/[\p{Cc}\u2028\u2029\s]+/gu, " ")
      .trim()
      // Neither closes the code block nor is read by the runner as a workflow command.
      .replaceAll("```", "'''")
      .replaceAll("##[", "## [")
  );
}

const cut = (line) => (line.length > MAX_LENGTH ? `${line.slice(0, MAX_LENGTH - 1)}…` : line);

const subagent = (input) => `${input?.subagent_type || "general-purpose"}: ${input?.description ?? ""}`;

/** Never an input as a whole: it can hold a file's contents. */
function identify(name, input) {
  if (name === "Bash") return commandNames(input?.command).join("; ");
  if (name === "Skill") return input?.skill ?? input?.command;
  if (name === "Agent" || name === "Task") return subagent(input);
  return [input?.pattern, input?.file_path ?? input?.notebook_path ?? input?.path].filter(Boolean).join(" ");
}

const publish = (text) => cut(clean(text ?? ""));
const describeCall = (name, input) => publish(`${name} ${identify(name, input) ?? ""}`);

/** Most commands start with a `cd`, which says nothing about what they do. */
function toolLabel({ name, input }) {
  if (name !== "Bash") return publish(name);
  const names = commandNames(input?.command);
  return publish(`Bash ${names.find((n) => n !== "cd") ?? names[0] ?? ""}`);
}

function parse(text) {
  try {
    return [JSON.parse(text)].flat();
  } catch {
    // One message per line. A run that was stopped can leave the last one cut off.
    return text.split("\n").flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  }
}

const numbered = (lines) => lines.map((line, i) => `${i + 1}. ${line}`);
const listed = (lines) => lines.map((line) => `- ${line}`);

function grouped(lines) {
  const counts = new Map();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([line, count]) => `${count} ${line}`);
}

function report(messages) {
  const tools = messages
    .filter((m) => m?.type === "assistant" && Array.isArray(m.message?.content))
    .flatMap((m) => m.message.content.filter((c) => c.type === "tool_use"));
  const results = messages.filter((m) => m?.type === "result");
  const { total_cost_usd: cost, num_turns: turns } = results.at(-1) ?? {};
  const denials = results.flatMap((r) => r.permission_denials ?? []);

  const sections = {
    Run: [
      `Cost: ${typeof cost === "number" ? `$${cost.toFixed(2)}` : "(unknown)"}`,
      `Turns: ${typeof turns === "number" ? turns : "(unknown)"}`,
    ],
    "Skills (Skill tool)": listed([
      ...new Set(tools.filter((t) => t.name === "Skill").map((t) => publish(identify(t.name, t.input)))),
    ]),
    Subagents: listed(
      tools.filter((t) => t.name === "Agent" || t.name === "Task").map((t) => publish(subagent(t.input))),
    ),
    "Tool use": grouped(tools.map(toolLabel)),
    "Tool calls": numbered(tools.map((t) => describeCall(t.name, t.input))),
    "Permission denials": numbered(denials.map((d) => describeCall(d.tool_name, d.tool_input))),
  };
  const text = Object.entries(sections)
    .map(([title, lines]) => `### ${title}\n\n\`\`\`text\n${lines.join("\n") || "(none)"}\n\`\`\`\n\n`)
    .join("");

  return { text, denied: denials.length };
}

const { FILE, GITHUB_STEP_SUMMARY } = process.env;
const log = FILE && existsSync(FILE) ? readFileSync(FILE, "utf8") : "";

if (!log) {
  console.log("Claude produced no execution log.");
} else {
  const { text, denied } = report(parse(log));
  process.stdout.write(text);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, text);
  if (denied) {
    console.log(`::warning::Claude was denied ${denied} tool call(s); see the agent report in the job summary.`);
  }
}
