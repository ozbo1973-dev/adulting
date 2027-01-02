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

function section(summary, title) {
  const match = summary.match(new RegExp(`^### ${title}\\n\\n\`\`\`text\\n([\\s\\S]*?)\\n\`\`\`$`, "m"));
  return match?.[1].split("\n");
}

describe("denied calls", () => {
  it("counts a denied multi-line command once, and lists it on one line", () => {
    const command = "cd /tmp\nls -la\necho done";
    const { log, summary } = run(bash(command), result({ permission_denials: [denial("Bash", { command })] }));

    expect(log).toContain("::warning::Claude was denied 1 tool call(s)");
    expect(section(summary, "Permission denials")).toEqual(["1. Bash cd; ls; echo"]);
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
    const { summary } = run(call("Grep", { pattern: "x".repeat(500) }));

    const [line] = section(summary, "Tool calls");
    expect(line).toBe(`1. Grep ${"x".repeat(114)}…`);
    expect(line.length - "1. ".length).toBe(120);
  });

  it("keeps the grouped counts", () => {
    const { summary } = run(bash("git status -s"), bash("cd /repo && git status"), call("Read", { file_path: "a" }));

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
    ["escaped JSON in double quotes", `curl -d "{\\"apiKey\\": \\"${fake}\\"}" https://example.com`],
    ["a flag's value on the next line", `vercel deploy --token \\\n  ${fake}`],
    ["a secret set after a flag", `gh -R o/r secret set X --body ${fake}`],
    ["a value piped into a Vercel update", `echo ${fake} | vercel env update X production`],
    ["an unlabelled value", `echo ${fake} >> .env`],
    ["a value from backticks", `API_TOKEN=\`echo ${fake}\` run`],
    ["a nested substitution", `API_TOKEN=$(echo $(date) ${fake}) run`],
    ["a partly quoted value", `DB_PASSWORD=ab"${fake}" run`],
    ["file contents from printf", `printf '%s' '${fake}' > a.ts`],
    ["file contents in inline code", `python3 -c "open('a','w').write('${fake}')"`],
    ["an unknown program", `${fake} --version`],
    ["an unknown subcommand", `git ${fake}`],
    ["an indented delimiter in a heredoc", `cat <<EOF\n  EOF\n${fake}\nEOF`],
  ])("hides %s in the log and the summary", (_name, command) => {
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

  it.each([
    ["a program and its subcommand", "git push origin main", "git push"],
    ["a subcommand of a subcommand", "gh pr create --title x", "gh pr create"],
    ["a subcommand after a flag with a value", "git -C push status", "git status"],
    ["a command after an assignment", 'CI="a b" pnpm test', "pnpm test"],
    ["each command in a list or a pipe", "cd /repo && git diff 2>&1 | head -5", "cd; git diff; head"],
    ["the commands in a loop", "for f in a b; do cat $f; done", "cat"],
    ["a command after a heredoc", "cat > a.ts <<'EOF'\ngit push\n  EOF\nrm -rf\nEOF\npnpm test", "cat; pnpm test"],
    ["a command after a here-string", "grep a <<<word\npnpm test", "grep; pnpm test"],
    ["a command after a shift in arithmetic", "echo $((1<<n))\npnpm test", "echo; (other); pnpm test"],
    ["no command from a quoted string or a comment", "# don't\necho 'x; git push'", "echo"],
    ["an unlisted program as other", "mytool run", "(other)"],
  ])("shows %s", (_name, command, shown) => {
    expect(section(run(bash(command)).summary, "Tool calls")).toEqual([`1. Bash ${shown}`]);
  });

  it.each([
    ["a known token prefix", "ghp_" + fake],
    ["a named value", `API_KEY=${fake}`],
    ["a JSON value", `"clientSecret": "${fake}"`],
    ["a bearer token", `Bearer ${fake}`],
    ["a password in a URL", `postgres://admin:${fake}@db.example.com`],
    ["a token that the cut would split", `${"x".repeat(100)} ${"ghp_" + fake}`],
  ])("masks %s in a search pattern and a subagent's description", (_name, text) => {
    const { log, summary } = run(call("Grep", { pattern: text }), call("Agent", { description: text }));

    for (const output of [log, summary]) expect(output).not.toContain("FAKE");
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

  it("lists a call whose input is null", () => {
    const { status, summary } = run(
      call("Agent", null),
      result({ permission_denials: [denial("Bash", null), denial("Read", null)] }),
    );

    expect(status).toBe(0);
    expect(section(summary, "Permission denials")).toEqual(["1. Bash", "2. Read"]);
  });

  it("copes with a huge input", () => {
    const huge = "x".repeat(200_000);
    const { status } = run(bash(huge), bash("<<a".repeat(50_000)), call("Grep", { pattern: huge }));

    expect(status).toBe(0);
  });

  it("reads one message per line, skipping a line that was cut off", () => {
    const text = `${JSON.stringify(bash("pnpm test"))}\n${JSON.stringify(result({ num_turns: 2 }))}\n{"type":"assis`;
    const { status, summary } = runText(text);

    expect(status).toBe(0);
    expect(section(summary, "Run")).toContain("Turns: 2");
    expect(section(summary, "Tool calls")).toEqual(["1. Bash pnpm test"]);
  });
});
