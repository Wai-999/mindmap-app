import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, expect, _electron as electron, type ElectronApplication, type Page, type Request } from "@playwright/test";

// 2b-18: the save sent while a page is being left (navigator.sendBeacon) must arrive as
// application/json, since the routes now refuse anything else. Checked on the real
// Electron app, on a throwaway data folder.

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

test.beforeAll(() => {
  if (!fs.existsSync(path.join(ROOT, ".next/standalone.tar.gz"))) {
    throw new Error("Run `npm run electron:prepare` first.");
  }
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "mindmap-desktop-beacon-"));
});

test.afterAll(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

test("leaving a map right after an edit: the beacon arrives as application/json and saves", async () => {
  const { app, page, origin } = await launch();
  const id = await page.evaluate(async () => {
    const res = await fetch("/api/mindmaps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Beacon test" }),
    });
    return ((await res.json()) as { id: string }).id;
  });
  await page.goto(`${origin}/mindmap/${id}`);
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("ပို့ချိန် sent on leaving");

  const saves: Request[] = [];
  page.on("request", (r) => {
    if (r.url() === `${origin}/api/mindmaps/${id}` && r.method() !== "GET") saves.push(r);
  });
  // Enter commits the label; leaving at once (well inside the 800 ms autosave wait)
  // makes the page-leave beacon carry it.
  await page.keyboard.press("Enter");
  await page.goto(`${origin}/dashboard`);

  // Leaving fires the beacon (beforeunload/pagehide) and then, as the page is hidden,
  // the normal save too (PATCH) — both must be JSON.
  await expect.poll(() => saves.some((r) => r.method() === "POST"), { timeout: 10_000 }).toBe(true);
  const beacon = saves.find((r) => r.method() === "POST")!;
  expect(beacon.resourceType()).toBe("ping"); // sent by navigator.sendBeacon
  for (const r of saves) {
    const type = (await r.allHeaders())["content-type"];
    console.log(`save on leaving: ${r.method()} (${r.resourceType()}) content-type ${type}`);
    expect(type).toBe("application/json");
  }

  await expect
    .poll(
      () => page.evaluate(async (mapId) => (await (await fetch(`/api/mindmaps/${mapId}`)).text()), id),
      { timeout: 10_000 },
    )
    .toContain("ပို့ချိန် sent on leaving");
  await quit(app);
});
