import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../.github/actions/agent-report/report.mjs", import.meta.url));

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-report-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const call = (name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const bash = (command) => call("Bash", { command });
const result = (fields = {}) => ({ type: "result", permission_denials: [], ...fields });
const denial = (tool_name, tool_input) => ({ tool_name, tool_input });

/** `null` leaves the file missing. */
function runText(text) {
  const file = join(dir, "execution.json");
  const summaryFile = join(dir, "summary.md");
  if (text !== null) writeFileSync(file, text);
  writeFileSync(summaryFile, "");
  const { status, stdout } = spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, FILE: file, GITHUB_STEP_SUMMARY: summaryFile },
  });
  return { status, log: stdout, summary: readFileSync(summaryFile, "utf8") };
}

const run = (...messages) => runText(JSON.stringify(messages));

/** The lines inside the code block under a summary heading. */
function section(summary, title) {
  const match = summary.match(new RegExp(`^### ${title}\\n\\n\`\`\`text\\n([\\s\\S]*?)\\n\`\`\`$`, "m"));
  return match?.[1].split("\n");
}

describe("denied calls", () => {
  it("counts a denied multi-line command once, and lists it on one line", () => {
    const command = "cd /tmp\nls -la\necho done";
    const { log, summary } = run(bash(command), result({ permission_denials: [denial("Bash", { command })] }));

    expect(log).toContain("::warning::Claude was denied 1 tool call(s)");
    expect(section(summary, "Permission denials")).toEqual(["1. Bash cd /tmp ls -la echo done"]);
  });

  it("gives no warning when nothing was denied", () => {
    const { log, summary } = run(result());

    expect(log).not.toContain("::warning::");
    expect(section(summary, "Permission denials")).toEqual(["(none)"]);
  });
});

describe("what the run did", () => {
  it("shows cost and turns", () => {
    const { summary } = run(result({ total_cost_usd: 1.23456, num_turns: 17 }));

    expect(section(summary, "Run")).toEqual(["Cost: $1.23", "Turns: 17"]);
  });

  it("lists the tool calls in the order they ran, naming only what identifies each", () => {
    const { summary } = run(
      bash("pnpm test"),
      call("Read", { file_path: "/repo/a.ts" }),
      call("Grep", { pattern: "foo.*bar", path: "/repo/src" }),
      call("Skill", { skill: "tdd", args: "secret plans" }),
      call("Agent", { subagent_type: "Explore", description: "Map the change", prompt: "long prompt" }),
      call("TodoWrite", { todos: [{ content: "private" }] }),
      result(),
    );

    expect(section(summary, "Tool calls")).toEqual([
      "1. Bash pnpm test",
      "2. Read /repo/a.ts",
      "3. Grep foo.*bar /repo/src",
      "4. Skill tdd",
      "5. Agent Explore: Map the change",
      "6. TodoWrite",
    ]);
    expect(section(summary, "Skills \\(Skill tool\\)")).toEqual(["- tdd"]);
    expect(section(summary, "Subagents")).toEqual(["- Explore: Map the change"]);
    expect(summary).not.toMatch(/secret plans|long prompt|private/);
  });

  it("cuts a long call to 120 characters", () => {
    const { summary } = run(bash(`echo ${"x".repeat(500)}`));

    const [line] = section(summary, "Tool calls");
    expect(line).toBe(`1. Bash echo ${"x".repeat(109)}…`);
    expect(line.length - "1. ".length).toBe(120);
  });

  it("keeps the grouped counts", () => {
    const { summary } = run(bash("git status -s"), bash("git status"), call("Read", { file_path: "a" }));

    expect(section(summary, "Tool use")).toEqual(["2 Bash git status", "1 Read"]);
  });

  it("has no slash-command section, which the execution file cannot fill", () => {
    expect(run(result()).summary).not.toContain("Slash commands");
  });
});

describe("safety in a public repo", () => {
  // Built from parts so that secret scanners don't take the fixtures for real credentials.
  const fake = "FAKE0123456789abcdefFAKE";

  it.each([
    ["a GitHub token", `git push ${"ghp_" + fake}`],
    ["a fine-grained GitHub token", `echo ${"github_pat_" + fake}`],
    ["an Anthropic key", `echo ${"sk-ant-api03-" + fake}`],
    ["a token variable", `GH_TOKEN=${fake} gh pr list`],
    ["a quoted secret variable", `export CRON_SECRET="two words ${fake}"`],
    ["a JSON key", `curl -d '{"apiKey": "${fake}"}' https://example.com`],
    ["a password flag", `login --password ${fake}`],
    ["a key header", `curl -H "X-Api-Key: ${fake}" https://example.com`],
    ["a secret set on GitHub", `gh secret set DEPLOY --body ${fake}`],
    ["a bearer token", `curl -H "Authorization: Bearer ${fake}" https://example.com`],
    ["a password in a URL", `psql postgres://admin:${fake}@db.example.com/app`],
    ["a curl user password", `curl -u admin:${fake} https://example.com`],
    ["a token that the cut would split", `echo ${"x".repeat(100)} ${"ghp_" + fake}`],
    ["an ANSI-quoted value", `API_TOKEN=$'${fake}'`],
    ["an escaped-quoted value", `bash -c "API_TOKEN=\\"${fake}\\" run"`],
    ["a value with an escaped quote", `PASSWORD="ab\\"cd ${fake}"`],
    ["a value from a substitution", `AUTH_SECRET=$(echo ${fake})`],
    ["a short password name", `DB_PASS=${fake} MONGO_PWD=${fake} psql`],
    ["a token read from a here-string", `gh auth login --with-token <<< ${fake}`],
    ["a value piped into a secret", `echo ${fake} | gh secret set DEPLOY`],
    ["a secret body with no space", `gh secret set DEPLOY -b"${fake}"`],
    ["a value piped into Vercel", `printf ${fake} | vercel env add CRON_SECRET production`],
    ["a registry token setting", `npm config set //registry.npmjs.org/:_authToken ${fake}`],
    ["a token as a URL's user", `git clone https://${fake}@github.com/a/b.git`],
    ["a URL password with an at sign", `psql postgres://u:p@ss${fake}@db.example.com/app`],
    ["a URL password with a slash", `mongosh mongodb+srv://u:ab/${fake}@db.example.com`],
    ["a quoted bearer token", `curl -H 'Authorization: Bearer "${fake}"' https://example.com`],
    ["another authorization scheme", `curl -H "Authorization: ApiKey ${fake}" https://example.com`],
    ["a Vercel token", `echo ${"vcp_" + fake}`],
    ["a curl user joined to its flag", `curl -uadmin:${fake} https://example.com`],
    ["a MySQL password", `mysql -u root -p${fake} app`],
    ["a Redis password", `redis-cli -a ${fake} ping`],
    ["a short token flag", `vercel deploy -t ${fake}`],
    ["a cookie", `curl -H "Cookie: session=${fake}" https://example.com`],
    ["a signed URL", `curl "https://example.com/file?sig=${fake}"`],
  ])("masks %s in the log and the summary", (_name, command) => {
    const { log, summary } = run(bash(command), result({ permission_denials: [denial("Bash", { command })] }));

    for (const output of [log, summary]) expect(output).not.toContain("FAKE");
    expect(section(summary, "Tool calls")).toHaveLength(1);
  });

  it("never shows what an edit or a write holds", () => {
    const edit = { file_path: "/repo/.env.example", old_string: "OLD CONTENTS", new_string: "NEW CONTENTS" };
    const write = { file_path: "/repo/b.ts", content: "WRITTEN CONTENTS" };
    const { log, summary } = run(
      call("Edit", edit),
      call("Write", write),
      { type: "user", message: { content: [{ type: "tool_result", content: "RESULT CONTENTS" }] } },
      result({ permission_denials: [denial("Edit", edit), denial("Write", write)] }),
    );

    for (const output of [log, summary]) expect(output).not.toContain("CONTENTS");
    expect(section(summary, "Permission denials")).toEqual(["1. Edit /repo/.env.example", "2. Write /repo/b.ts"]);
  });

  it("leaves out the body of a heredoc, and keeps what follows it", () => {
    const { summary } = run(bash("cat > a.ts <<'EOF'\nFILE CONTENTS\nEOF\npnpm test"));

    expect(section(summary, "Tool calls")).toEqual(["1. Bash cat > a.ts <<'EOF' … pnpm test"]);
  });

  it.each([
    ["a hyphenated delimiter", "cat <<'END-OF'\nFILE CONTENTS\nEND-OF"],
    ["a delimiter with a space", 'cat <<"E F"\nFILE CONTENTS\nE F'],
    ["two on one line", "cat <<A <<B\nFILE CONTENTS\nA\nMORE CONTENTS\nB"],
    ["no closing delimiter", "cat <<EOF\nFILE CONTENTS"],
  ])("leaves out the body of a heredoc with %s", (_name, command) => {
    expect(run(bash(command)).summary).not.toContain("CONTENTS");
  });

  it("shows only the name of a command that takes a secret", () => {
    const { summary } = run(bash("echo value | gh secret set DEPLOY"));

    expect(section(summary, "Tool calls")).toEqual(["1. Bash gh secret set ***"]);
  });

  it("does not take a flag-like part of a word for a flag", () => {
    const { summary } = run(bash("ssh-keygen -y"));

    expect(section(summary, "Tool calls")).toEqual(["1. Bash ssh-keygen -y"]);
  });

  it("does not take a shift in arithmetic for a heredoc", () => {
    const { summary } = run(bash("echo $((1<<n))\npnpm test"));

    expect(section(summary, "Tool calls")).toEqual(["1. Bash echo $((1<<n)) pnpm test"]);
  });

  it("keeps a here-string and the lines after it", () => {
    const { summary } = run(bash("grep a <<<word\npnpm test"));

    expect(section(summary, "Tool calls")).toEqual(["1. Bash grep a <<<word pnpm test"]);
  });

  it("gives no text a line of its own, so none can start a workflow command or close the code block", () => {
    const hostile = "x\r\n```\n::error::boom ##[error]boom";
    const { log, summary } = run(
      bash(hostile),
      call("Skill", { skill: hostile }),
      call("Agent", { subagent_type: hostile, description: hostile }),
      call(hostile, {}),
    );

    expect(log).not.toMatch(/^\s*::/m);
    expect(log).not.toContain("##[");
    expect(summary.match(/```/g)).toHaveLength(12);
  });
});

describe("unusual execution files", () => {
  it.each([
    ["missing", null],
    ["empty", ""],
  ])("says there is no log when the file is %s", (_name, text) => {
    const { status, log } = runText(text);

    expect(status).toBe(0);
    expect(log).toContain("Claude produced no execution log.");
  });

  it("reports what a session with no result message has", () => {
    const { status, summary } = run(bash("pnpm test"));

    expect(status).toBe(0);
    expect(section(summary, "Run")).toEqual(["Cost: (unknown)", "Turns: (unknown)"]);
    expect(section(summary, "Tool calls")).toEqual(["1. Bash pnpm test"]);
  });

  it("reads one message per line, skipping a line that was cut off", () => {
    const text = `${JSON.stringify(bash("pnpm test"))}\n${JSON.stringify(result({ num_turns: 2 }))}\n{"type":"assis`;
    const { status, summary } = runText(text);

    expect(status).toBe(0);
    expect(section(summary, "Run")).toContain("Turns: 2");
    expect(section(summary, "Tool calls")).toEqual(["1. Bash pnpm test"]);
  });
});
