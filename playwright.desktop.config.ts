import { defineConfig } from "@playwright/test";

// Drives the real Electron app (electron/main.js + the standalone server bundle) on a
// throwaway data folder. Needs a current bundle first: `npm run electron:prepare`.
export default defineConfig({
  testDir: "./tests/e2e-desktop",
  timeout: 120_000,
  workers: 1,
  reporter: "list",
});
