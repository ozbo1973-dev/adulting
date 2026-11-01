import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}", ".claude/hooks/**/*.test.mjs"],
    environment: "node",
    // Booting an in-memory PGlite database can take a few seconds on a busy machine.
    testTimeout: 30_000,
    // Each test file boots its own PGlite database, so running many at once exhausts
    // memory on an 8 GB machine and DB tests time out. Override with `--maxWorkers=N`.
    maxWorkers: 2,
    globalSetup: ["packages/database/src/test-global-setup.ts"],
  },
});
