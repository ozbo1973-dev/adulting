import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/src/**/*.test.{ts,tsx}"],
    environment: "node",
    // Booting an in-memory PGlite database takes a few seconds on a cold start.
    testTimeout: 30_000,
  },
});
