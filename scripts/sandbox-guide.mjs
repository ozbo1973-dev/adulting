// Asks for an issue number and a branch name, then prints the sandbox steps for that issue to
// copy and paste. It only prints: it never runs any of them. Usage: pnpm sandbox:guide
import { createInterface } from "node:readline/promises";

const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.on("close", () => process.exit());

/**
 * @param {string} question
 * @param {RegExp} pattern
 * @param {string} hint
 */
async function ask(question, pattern, hint) {
  for (;;) {
    const answer = (await rl.question(question)).trim();
    if (pattern.test(answer)) return answer;
    console.log(hint);
  }
}

const issueNum = await ask("Issue number: ", /^\d+$/, "Enter digits only, such as 123.");
const brchName = await ask(
  "Branch name: ",
  /^\w[\w./-]*$/,
  "Use letters, numbers, and . _ / - only, such as feature/123-short-name.",
);
const sandbox = `issue-${issueNum}`;

console.log(`
Sandbox steps for issue ${issueNum} on ${brchName}. Nothing below has been run.

1. Terminal: check the branch you are starting from

git branch --show-current

2. Terminal: start the sandbox

sbx run --clone --name ${sandbox} claude

3. Second terminal: allow network access

sbx policy allow network --sandbox ${sandbox} "api.github.com:443,registry.npmjs.org:443,nodejs.org:443"

4. Claude in the sandbox: open /config and set

   Auto-compact window: 200k
   Continue automatically at usage limit: off
   Session recap: off

5. Claude in the sandbox: start the work

/implement ${issueNum}. Work on a new branch, ${brchName}. Commit there, but don't push.

6. Second terminal: when the work is committed, fetch and push it

git fetch sandbox-${sandbox}
git switch -c ${brchName} sandbox-${sandbox}/${brchName}
git push -u origin ${brchName}

7. Second terminal: once the push has worked, remove the sandbox

sbx rm ${sandbox}
`);
rl.close();
