import { defineConfig, devices } from "@playwright/test";
import { DEMO_SESSION } from "./e2e/demo-session";

// Smoke tests drive the real pages through Next into the API, against the database in DATABASE_URL.
// Locally they reuse a running `pnpm dev`; CI builds and serves the app as production does.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // Every test is the one demo user, so they run one at a time.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    // BETTER_AUTH_URL's origin: auth rejects requests from any other.
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "sign-in", testMatch: /sign-in\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    {
      name: "chromium",
      testIgnore: /new-user\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], storageState: DEMO_SESSION },
      dependencies: ["sign-in"],
    },
    // Last: its reminder sweeps send every user's Reminders due, the demo user's too, whose counts the others assert.
    {
      name: "new-user",
      testMatch: /new-user\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["chromium"],
    },
  ],
  webServer: {
    command: process.env.CI ? "pnpm build && pnpm start" : "pnpm dev",
    url: "http://localhost:3000/sign-in",
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
