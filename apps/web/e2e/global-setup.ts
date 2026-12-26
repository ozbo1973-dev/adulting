import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The seed resets the demo user, so every run starts from it. */
export default function globalSetup() {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  execSync("pnpm db:migrate && pnpm db:seed", { cwd: root, stdio: "inherit" });
}
