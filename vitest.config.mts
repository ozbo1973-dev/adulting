import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
    environment: "node",
    // Booting an in-memory PGlite database can take a few seconds on a busy machine.
    testTimeout: 30_000,
    globalSetup: ["packages/database/src/test-global-setup.ts"],
  },
});
