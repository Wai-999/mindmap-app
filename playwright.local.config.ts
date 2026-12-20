import path from "node:path";
import { defineConfig } from "@playwright/test";

// Desktop-mode server checks: runs the app the way electron/main.js does
// (LOCAL_NO_AUTH + a launch secret, SQLite) and probes the local-server guard with
// real HTTP requests. Separate from playwright.config.ts because LOCAL_NO_AUTH
// changes auth for the whole server. Run with `npm run test:e2e:local`
// (stop any dev server first — see tests/e2e/global-setup.ts).
const dbPath = path.join(__dirname, "tests/e2e-local/.tmp/local.db");
export const LOCAL_PORT = 3301;
export const LAUNCH_SECRET = "e2e-local-launch-secret";

export default defineConfig({
  testDir: "./tests/e2e-local",
  globalSetup: "./tests/e2e-local/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${LOCAL_PORT}` },
  webServer: {
    command: `npx prisma generate --schema=prisma/local/schema.prisma && npx next dev --turbopack --port ${LOCAL_PORT}`,
    url: `http://127.0.0.1:${LOCAL_PORT}/favicon.ico`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: `file:${dbPath}`,
      NEXT_DIST_DIR: ".next-e2e-local",
      NEXTAUTH_URL: `http://127.0.0.1:${LOCAL_PORT}`,
      AUTH_TRUST_HOST: "true",
      PORT: String(LOCAL_PORT),
      LOCAL_NO_AUTH: "true",
      LOCAL_ORIGIN: `http://127.0.0.1:${LOCAL_PORT}`,
      LOCAL_LAUNCH_SECRET: LAUNCH_SECRET,
      ATTACHMENT_STORAGE_PATH: path.join(__dirname, "tests/e2e-local/.tmp/attachments"),
    },
  },
});
