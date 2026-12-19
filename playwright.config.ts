import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const testDbPath = path.join(__dirname, "tests/e2e/.tmp/e2e.db");

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  // Tests share one server/database and assert on global state (e.g. "no mindmaps
  // yet"), so they run serially rather than in parallel workers.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  webServer: {
    // Generate the SQLite (desktop-schema) Prisma client right before the server
    // boots. Doing it here rather than in globalSetup guarantees ordering: Playwright
    // can start webServer before globalSetup runs. global-teardown.ts restores the
    // default Postgres client afterwards.
    command: "npx prisma generate --schema=prisma/local/schema.prisma && npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: `file:${testDbPath}`,
      // Without this, the server falls back to .env's NEXTAUTH_URL (port 3000), and
      // NextAuth's own redirects (e.g. middleware sending a logged-out visitor to
      // /login) get built against that dead port instead of the actual 3100 the
      // tests run against.
      NEXTAUTH_URL: "http://127.0.0.1:3100",
      NEXT_DIST_DIR: ".next-e2e",
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
