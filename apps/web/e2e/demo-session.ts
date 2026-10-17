import { fileURLToPath } from "node:url";

/** The demo user's signed-in browser state, saved once per run by sign-in.setup.ts and loaded by every test. */
export const DEMO_SESSION = fileURLToPath(new URL(".auth/demo.json", import.meta.url));
