// Summarises a claude-code-action execution file in the log and the job summary. Run by action.yml.
// The repo is public, so both are too: a tool call is shown only by what identifies it, with anything
// that looks like a credential masked. Built-ins only, as the job may not have installed anything.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const MAX_LENGTH = 120;

const SECRET_NAME = String.raw`[\w-]*(?:token|secret|key|pass|pwd|cookie|signature|credential)[\w-]*`;
// A quoted string or a substitution, else a bare word. A quote that never closes runs to the end.
const VALUE = String.raw`(?:\$?"(?:\\[\s\S]|[^"\\])*"?|\$?'[^']*'?|\\"[\s\S]*?(?:\\"|$)|\$\([^)]*\)?|(?:\\.|[^\s"'&;|\\])+)`;

/** A mask that keeps what introduces a value, its first group, and replaces the value. */
const after = (introducer, flags = "gi") => new RegExp(`(${introducer})${VALUE}`, flags);

const MASKS = [
  // Known token prefixes: GitHub, Anthropic and OpenAI, Stripe, Resend, Vercel, npm, Slack, AWS, Google, JWTs.
  /\b(?:gh[pousr]_|github_pat_|sk-|sk_live_|sk_test_|rk_live_|rk_test_|whsec_|vc[piarck]_|npm_|xox[abprs]-)[\w-]{10,}/g,
  /\b(?:re_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,
  after(String.raw`\bbearer\s+`),
  after(String.raw`\bauthorization:\s*(?:[a-z]+[ \t]+)?`),
  // The user or password before a URL's host. A password may hold an unencoded slash.
  /(?<=\b[a-z][\w+.-]*:\/\/)(?:[^\s/"']+|[^\s/"':@]*:[^\s"']+)(?=@)/gi,
  after(String.raw`(?:\s-u|\s--user)[\s=]*["']?[^\s:"']+:`, "g"),
  after(String.raw`\bmysql\w*\b[^\n;&|]*?\s-p`, "g"),
  after(String.raw`\bredis-cli\b[^\n;&|]*?\s-a\s+`, "g"),
  after(String.raw`\bvercel\b[^\n;&|]*?\s-t\s+`, "g"),
  // NAME=value, NAME: value, "name": "value" and ?sig=value.
  after(String.raw`(?:${SECRET_NAME}["']?\s*[=:]|[?&]sig=)\s*`),
  after(String.raw`(?<![\w-])--?${SECRET_NAME}\s+`),
  after(String.raw`\bconfig\s+set\s+\S*(?:token|auth|password)\S*\s+`),
];

// These take a secret from anywhere in the command, such as a pipe into them, so only their name is shown.
const SECRET_COMMAND = /\bgh\s+(?:secret|variable)\s+set\b|\bgh\s+auth\s+login\b|\bvercel\s+env\s+add\b/;

// `<<<` is a here-string, which has no body.
const HEREDOC = /(?<!<)<<(?!<)-?[ \t]*(?:"([^"]*)"|'([^']*)'|\\?([^\s;&|<>()"']+))/g;

/** A heredoc holds the text of a file or a comment, so its body is left out. */
function withoutHeredocs(command) {
  const kept = [];
  const open = [];
  for (const line of command.split("\n")) {
    if (open.length) {
      if (line.trim() === open[0]) open.shift();
      continue;
    }
    // `<<` inside `((…))` is a shift.
    const openers = [...line.replace(/\(\(.*?\)\)/g, "").matchAll(HEREDOC)];
    open.push(...openers.map((m) => m[1] ?? m[2] ?? m[3]));
    kept.push(open.length ? `${line} …` : line);
  }
  return kept.join("\n");
}

/** `text` as one line that is safe to publish. Masked before any cut, which could split a token. */
function clean(text) {
  let safe = withoutHeredocs(String(text).replace(/\r\n?/g, "\n"));
  const secretCommand = safe.match(SECRET_COMMAND);
  if (secretCommand) safe = `${secretCommand[0]} ***`;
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

const subagent = (input) => `${input.subagent_type || "general-purpose"}: ${input.description ?? ""}`;

/** Never an input as a whole: it can hold a file's contents. */
function identify(name, input = {}) {
  if (name === "Bash") return input.command;
  if (name === "Skill") return input.skill ?? input.command;
  if (name === "Agent" || name === "Task") return subagent(input);
  return [input.pattern, input.file_path ?? input.notebook_path ?? input.path].filter(Boolean).join(" ");
}

const publish = (text) => cut(clean(text ?? ""));
// The name is cleaned apart from the rest, which a secret command replaces as a whole.
const describeCall = (name, input) => cut(`${clean(name)} ${clean(identify(name, input) ?? "")}`.trim());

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
      tools.filter((t) => t.name === "Agent" || t.name === "Task").map((t) => publish(subagent(t.input ?? {}))),
    ),
    "Tool use": grouped(
      tools.map((t) =>
        publish(
          t.name === "Bash"
            ? `Bash ${clean(t.input?.command ?? "")
                .split(" ", 2)
                .join(" ")}`
            : t.name,
        ),
      ),
    ),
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
