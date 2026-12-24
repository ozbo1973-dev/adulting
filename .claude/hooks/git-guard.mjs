// Pure matching logic for the block-main-git hook: no I/O, no git calls.
//
// A commit's branch is the one checked out where it runs: the hook's cwd, moved by each
// `cd`/`pushd` before it and by `git -C`. Known limits: a `cd` the guard can't follow
// (`cd -`, `cd "$DIR"`) falls back to the hook's cwd, and a `cd` inside `( ... )` is
// treated as lasting past the `)`. Words built at run time (`git push origin $(echo main)`)
// aren't expanded. This is a guard against agent slips, not a sandbox.

// `develop` is where agent work lands; GitHub lets admins push to it, and so local agents, which
// push with an admin's credentials, are held off here.
const PROTECTED = ["main", "develop"];

// git global options whose value is the next argument (`git -C <path> commit`).
const GLOBAL_OPTIONS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
]);

// `git push` options whose value is the next argument rather than `--opt=value`.
const PUSH_OPTIONS_WITH_VALUE = new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"]);

// Unquoted characters that end one simple command and start the next.
const SEPARATORS = new Set([";", "&", "|", "\n", "(", ")", "`"]);

const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

// Commands that run their arguments as a command: `sudo git commit`.
const PREFIX_COMMANDS = new Set(["sudo", "command", "env", "exec", "time", "nohup", "nice"]);

// Shells whose `-c` argument is itself a command to check.
const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);

/** @typedef {{ block: false } | { block: true, reason: string }} GuardResult */

/** @typedef {(dirs: string[]) => string | null} BranchAt The branch checked out after `cd`-ing through `dirs` from the hook's cwd, or null if none. */

/**
 * Decides whether a Bash command commits or pushes to a protected branch (`main`, `develop`).
 *
 * @param {string} command The Bash command the agent wants to run.
 * @param {string | null | BranchAt} branch The branch checked out where it will run, or a lookup by directory.
 * @returns {GuardResult}
 */
export function checkGitCommand(command, branch) {
  const branchAt = typeof branch === "function" ? branch : () => branch;
  for (const invocation of gitInvocations(command, [])) {
    const here = branchAt(invocation.dirs);
    if (invocation.subcommand === "commit" && here !== null && PROTECTED.includes(here)) {
      return { block: true, reason: blockedMessage("commit on", here) };
    }
    const pushed = invocation.subcommand === "push" ? protectedPushTarget(invocation.args, here) : null;
    if (pushed !== null) {
      return { block: true, reason: blockedMessage("push to", pushed) };
    }
  }
  return { block: false };
}

/**
 * @param {"commit on" | "push to"} action
 * @param {string} branch The protected branch the command would change.
 */
function blockedMessage(action, branch) {
  return [
    `Blocked: ${action} \`${branch}\`. \`${branch}\` is protected: agents may not commit or push to it.`,
    "Create or switch to a feature branch in a separate command first:",
    "  git checkout -b feature/<issue#>-<slug>",
    "then commit or push there. The hook checks the branch before the whole command runs,",
    "so `git checkout -b ... && git commit ...` in one call is still blocked.",
  ].join("\n");
}

/**
 * Every git invocation in a shell command, including those run through
 * `bash -c "..."`, `eval ...` or a prefix such as `sudo` or `env`.
 *
 * @param {string} command
 * @param {string[]} startDirs Directories already `cd`-ed through before this command.
 * @returns {Generator<{ subcommand: string, args: string[], dirs: string[] }>}
 */
function* gitInvocations(command, startDirs) {
  let dirs = startDirs;
  for (const words of splitCommands(command)) {
    const rest = stripPrefixes(words);
    const program = programName(rest[0]);
    if (program === "cd" || program === "pushd") {
      const target = cdTarget(rest.slice(1));
      dirs = target === null ? [] : [...dirs, target];
    } else if (program === "eval") {
      yield* gitInvocations(rest.slice(1).join(" "), dirs);
    } else if (SHELLS.has(program ?? "")) {
      const script = shellScript(rest.slice(1));
      if (script !== null) yield* gitInvocations(script, dirs);
    } else if (program === "git") {
      const invocation = parseGitArgs(rest.slice(1));
      if (invocation) yield { ...invocation, dirs: [...dirs, ...invocation.dirs] };
    }
  }
}

/**
 * The directory a `cd` moves to, or null if it can't be known before the command runs.
 *
 * @param {string[]} args Arguments after `cd`.
 * @returns {string | null}
 */
function cdTarget(args) {
  const target = args.find((arg) => !/^-[LPe@]+$/.test(arg) && arg !== "--");
  if (target === undefined) return "~";
  if (target === "-" || target.includes("$")) return null;
  return target;
}

/**
 * Splits a shell command into simple commands, each a list of words with quotes removed.
 * Separators inside quotes are kept as text, so a commit message can't split a command.
 *
 * @param {string} command
 * @returns {string[][]}
 */
function splitCommands(command) {
  /** @type {string[][]} */
  const commands = [];
  /** @type {string[]} */
  let words = [];
  let word = "";
  let inWord = false;
  /** @type {"'" | '"' | null} */
  let quote = null;

  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  /** @type {{ delimiter: string, stripTabs: boolean }[]} Heredocs whose bodies start after this line. */
  let heredocs = [];

  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    if (!quote && char === "<" && command[i + 1] === "<" && command[i + 2] !== "<") {
      const heredoc = readHeredocStart(command, i + 2);
      if (heredoc) {
        endWord();
        heredocs.push(heredoc);
        i = heredoc.end - 1;
        continue;
      }
    }
    if (!quote && char === "\n" && heredocs.length > 0) {
      // A heredoc body is text fed to stdin, not shell: skip it up to its delimiter line.
      for (const { delimiter, stripTabs } of heredocs) {
        while (i < command.length) {
          const lineEnd = command.indexOf("\n", i + 1);
          const end = lineEnd === -1 ? command.length : lineEnd;
          const line = command.slice(i + 1, end);
          i = end;
          if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
        }
      }
      heredocs = [];
      endCommand();
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      // In double quotes a backslash escapes only these, so `"C:\Users"` keeps its backslash.
      else if (char === "\\" && quote === '"' && '$`"\\\n'.includes(command[i + 1] ?? "")) word += command[++i];
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      inWord = true;
    } else if (char === "\\" && i + 1 < command.length) {
      const next = command[++i];
      // A backslash-newline is a line continuation, not part of a word.
      if (next !== "\n") {
        word += next;
        inWord = true;
      }
    } else if (SEPARATORS.has(char)) {
      endCommand();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word += char;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

/**
 * Reads the delimiter after `<<` or `<<-`, e.g. `EOF`, `'EOF'` or `"EOF"`.
 *
 * @param {string} command
 * @param {number} start Index just after `<<`.
 * @returns {{ delimiter: string, stripTabs: boolean, end: number } | null}
 */
function readHeredocStart(command, start) {
  let i = start;
  const stripTabs = command[i] === "-";
  if (stripTabs) i++;
  while (command[i] === " " || command[i] === "\t") i++;
  const match = /^(?:'([^'\n]*)'|"([^"\n]*)"|([^\s;&|()<>`'"]+))/.exec(command.slice(i));
  if (!match) return null;
  const delimiter = match[1] ?? match[2] ?? (match[3] ?? "").replace(/\\/g, "");
  return { delimiter, stripTabs, end: i + match[0].length };
}

/**
 * Drops leading env assignments and wrappers that run the rest as a command (`sudo git ...`).
 *
 * @param {string[]} words
 */
function stripPrefixes(words) {
  let i = 0;
  while (i < words.length && (ENV_ASSIGNMENT.test(words[i]) || PREFIX_COMMANDS.has(words[i]))) i++;
  return words.slice(i);
}

/** @param {string | undefined} word e.g. `git`, `/usr/bin/git`, `C:/Git/bin/git.exe`. */
function programName(word) {
  return word?.split(/[\\/]/).pop()?.replace(/\.exe$/i, "");
}

/**
 * The script passed to a shell with `-c` (or a flag group ending in `c`, like `-lc`).
 *
 * @param {string[]} args Arguments after the shell's name.
 * @returns {string | null}
 */
function shellScript(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("-")) return null;
    if (/^-[a-z]*c[a-z]*$/.test(arg)) return args[i + 1] ?? null;
  }
  return null;
}

/**
 * Finds the git subcommand and its arguments, skipping git's global options.
 *
 * @param {string[]} args Arguments after `git`.
 * @returns {{ subcommand: string, args: string[], dirs: string[] } | null}
 */
function parseGitArgs(args) {
  /** @type {string[]} Each `-C <path>`, which git applies in order. */
  const dirs = [];
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C" && i + 1 < args.length) dirs.push(args[i + 1]);
    if (GLOBAL_OPTIONS_WITH_VALUE.has(args[i])) i++;
    i++;
  }
  if (i >= args.length) return null;
  return { subcommand: args[i], args: args.slice(i + 1), dirs };
}

/**
 * @param {string[]} args Arguments after `git push`.
 * @param {string | null} branch
 * @returns {string | null} The protected branch the push changes, or null if none.
 */
function protectedPushTarget(args, branch) {
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    // These push every local branch, protected ones included, whichever is checked out.
    if (arg === "--all" || arg === "--branches" || arg === "--mirror") return PROTECTED[0];
    if (PUSH_OPTIONS_WITH_VALUE.has(arg)) i++;
    else if (!arg.startsWith("-")) positional.push(arg);
  }
  const refspecs = positional.slice(1);
  // With no refspec, git pushes the current branch (push.default=simple).
  if (refspecs.length === 0) return branch !== null && PROTECTED.includes(branch) ? branch : null;
  for (const refspec of refspecs) {
    const target = protectedRefspecTarget(refspec, branch);
    if (target !== null) return target;
  }
  return null;
}

/**
 * @param {string} refspec e.g. `main`, `+main`, `HEAD:main`, `feature/x:refs/heads/main`.
 * @param {string | null} branch
 * @returns {string | null} The protected branch the refspec pushes to, or null if none.
 */
function protectedRefspecTarget(refspec, branch) {
  const spec = refspec.replace(/^\+/, "");
  const colon = spec.indexOf(":");
  let destination = colon === -1 ? spec : spec.slice(colon + 1);
  // `git push origin HEAD` pushes the current branch to its namesake.
  if (destination === "HEAD" || destination === "@") destination = branch ?? "";
  const name = destination.replace(/^(refs\/)?heads\//, "");
  return PROTECTED.includes(name) ? name : null;
}
