import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

// node:sqlite via require: the project's @types/node (v20) predates its types.
const require = createRequire(__filename);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (p: string, o?: { readOnly?: boolean }) => {
    prepare: (sql: string) => { get: (...a: unknown[]) => unknown };
    close: () => void;
  };
};

const ROOT = path.resolve(__dirname, "../..");
let userData: string;

async function launch(): Promise<{ app: ElectronApplication; page: Page; origin: string }> {
  const app = await electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: { ...process.env, MINDMAP_USER_DATA_DIR: userData, ELECTRON_START_URL: "" },
  });
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 60_000 });
  return { app, page, origin: new URL(page.url()).origin };
}

async function quit(app: ElectronApplication) {
  const closed = app.waitForEvent("close");
  await app.evaluate(({ app: electronApp }) => electronApp.quit());
  await closed;
}

function mapContent(id: string): string {
  const db = new DatabaseSync(path.join(userData, "mindmap.db"), { readOnly: true });
  try {
    return (db.prepare("SELECT content FROM mindmaps WHERE id = ?").get(id) as { content: string }).content;
  } finally {
    db.close();
  }
}

test.beforeAll(() => {
  if (!fs.existsSync(path.join(ROOT, ".next/standalone.tar.gz"))) {
    throw new Error("Run `npm run electron:prepare` first.");
  }
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "mindmap-desktop-e2e-"));
});

test.afterAll(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

let mapId = "";

test("an edit typed right before Cmd+Q is saved (quit asks the page to save first)", async () => {
  const { app, page, origin } = await launch();
  mapId = await page.evaluate(async () => {
    const res = await fetch("/api/mindmaps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Quit test" }),
    });
    return ((await res.json()) as { id: string }).id;
  });
  await page.goto(`${origin}/mindmap/${mapId}`);
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("ကျောင်းစာ saved by quit");
  // No Enter, no waiting for autosave: quit while the label is still being typed.
  await quit(app);
  expect(mapContent(mapId)).toContain("ကျောင်းစာ saved by quit");

  // Quitting also took a running backup (VACUUM INTO), which already has the edit.
  const backups = fs.readdirSync(path.join(userData, "backups")).filter((n) => /^auto-.*\.db$/.test(n));
  expect(backups).toHaveLength(1);
  const snap = new DatabaseSync(path.join(userData, "backups", backups[0]), { readOnly: true });
  try {
    expect((snap.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check).toBe("ok");
    const row = snap.prepare("SELECT content FROM mindmaps WHERE id = ?").get(mapId) as { content: string };
    expect(row.content).toContain("ကျောင်းစာ saved by quit");
  } finally {
    snap.close();
  }
});

test("the backup route only answers the app itself", async () => {
  const { app, origin } = await launch();
  // Same machine, right Host and Origin, but no launch cookie (e.g. the user's browser).
  const res = await fetch(`${origin}/api/local/backup`, { method: "POST", headers: { Origin: origin } });
  expect(res.status).toBe(403);
  const cross = await fetch(`${origin}/api/local/backup`, { method: "POST", headers: { Origin: "https://evil.example" } });
  expect(cross.status).toBe(403);
  await quit(app);
});

test("the local server is restarted on the same address after it dies, and saving resumes", async () => {
  const { app, page, origin } = await launch();
  await page.goto(`${origin}/mindmap/${mapId}`);
  await expect(page.getByText("ကျောင်းစာ saved by quit")).toBeVisible();

  const serverPid = await app.evaluate(({ app: electronApp }) => {
    const proc = electronApp.getAppMetrics().find((m) => m.type === "Utility" && m.name === "mindmap-server");
    return proc?.pid ?? null;
  });
  expect(serverPid).not.toBeNull();
  process.kill(serverPid!, "SIGKILL");

  await expect(page.getByText("Reconnecting…")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Reconnected")).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).origin).toBe(origin);

  await page.getByText("ကျောင်းစာ saved by quit").click();
  await page.keyboard.press("Enter");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("after the restart");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 15_000 });
  await quit(app);
  expect(mapContent(mapId)).toContain("after the restart");
});
