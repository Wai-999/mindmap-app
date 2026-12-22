import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

// node:sqlite via require: the project's @types/node (v20) predates its types.
const require = createRequire(__filename);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (p: string, o?: { readOnly?: boolean }) => {
    prepare: (sql: string) => { all: (...a: unknown[]) => unknown[] };
    close: () => void;
  };
};

// The menu bar (2b-17), driven through the real electron/main.js on a throwaway data
// folder. Menu items are clicked through Electron's own Menu objects; message boxes and
// "open in Finder" are replaced inside the test app so nothing appears on screen.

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

/** Clicks File ▸ New Map, Help ▸ Keyboard Shortcuts, … as the menu bar would. */
async function clickMenu(app: ElectronApplication, menu: string, item: string) {
  await app.evaluate(
    ({ Menu }, [menuLabel, itemLabel]) => {
      const top = Menu.getApplicationMenu()!.items.find((i) => i.label === menuLabel)!;
      const entry = top.submenu!.items.find((i) => i.label === itemLabel)!;
      entry.click();
    },
    [menu, item],
  );
}

let mainId = 0;
const edited = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)!.isDocumentEdited(), mainId);

test.beforeAll(() => {
  if (!fs.existsSync(path.join(ROOT, ".next/standalone.tar.gz"))) {
    throw new Error("Run `npm run electron:prepare` first.");
  }
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "mindmap-desktop-menu-"));
});

test.afterAll(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

test("menu bar: Electron's menus kept, New Map saves first, edited dot, shortcuts, backups", async () => {
  const { app, page, origin } = await launch();
  mainId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].id);

  const bar = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items.map((m) => ({
      label: m.label,
      items: m.submenu!.items.map((i) => ({ label: i.label, role: i.role ?? null, reg: i.registerAccelerator })),
    })),
  );
  const labels = bar.map((m) => m.label);
  expect(labels.slice(-5)).toEqual(["File", "Edit", "View", "Window", "Help"]);
  const edit = bar.find((m) => m.label === "Edit")!.items;
  for (const role of ["undo", "redo", "cut", "copy", "paste", "selectall"]) {
    expect(edit.map((i) => i.role)).toContain(role);
  }
  expect(edit.filter((i) => i.role === "undo" || i.role === "redo").map((i) => i.reg)).toEqual([false, false]);
  expect(bar.find((m) => m.label === "Help")!.items.map((i) => i.label)).toEqual(["Keyboard Shortcuts"]);

  // File ▸ New Map from the dashboard opens a new, empty map — even chosen while the
  // page is still starting: its scripts are held back here for a second, so the bridge
  // isn't listening yet and the preload must hold the command for it.
  const slowScripts = async (route: import("@playwright/test").Route) => {
    await new Promise((r) => setTimeout(r, 1000));
    await route.continue().catch(() => {}); // unroute below may already have let it through
  };
  await page.route("**/_next/static/chunks/**", slowScripts);
  await page.goto(`${origin}/dashboard`, { waitUntil: "commit" });
  await page.waitForFunction(() => typeof window.mindmapDesktop?.onMenuCommand === "function", undefined, {
    polling: 5,
  });
  await clickMenu(app, "File", "New Map");
  await page.unroute("**/_next/static/chunks/**", slowScripts);
  await page.waitForURL(/\/mindmap\/[^/]+$/, { timeout: 20_000 });
  const firstId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  expect(await edited(app)).toBe(false);

  // Typing a label (not finished, not saved yet): the dot shows (macOS).
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("ကျောင်းစာ before New Map");
  if (process.platform === "darwin") await expect.poll(() => edited(app)).toBe(true);

  // New Map now: the label is finished and saved before the new map opens.
  await clickMenu(app, "File", "New Map");
  await page.waitForURL((url) => url.pathname.startsWith("/mindmap/") && !url.pathname.endsWith(firstId), {
    timeout: 20_000,
  });
  const saved = await page.evaluate(async (id) => (await (await fetch(`/api/mindmaps/${id}`)).text()), firstId);
  expect(saved).toContain("ကျောင်းစာ before New Map");
  await expect.poll(() => edited(app)).toBe(false);

  // Help ▸ Keyboard Shortcuts: in a map, the map's own list (just one).
  await clickMenu(app, "Help", "Keyboard Shortcuts");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A label still being typed when Back Up Now is chosen is in the backup.
  await page.locator(".react-flow__node").first().click();
  await page.keyboard.press("Tab");
  await expect(page.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.type("ဒါလည်း backed up");

  // File ▸ Back Up Now: save, a running backup, then a message (replaced here) offering the folder.
  await app.evaluate(({ dialog, shell }) => {
    const g = globalThis as unknown as { boxes: unknown[]; opened: string[] };
    g.boxes = [];
    g.opened = [];
    dialog.showMessageBox = (async (...args: unknown[]) => {
      g.boxes.push(args[args.length - 1]);
      return { response: 1, checkboxChecked: false }; // "Show Backups"
    }) as typeof dialog.showMessageBox;
    shell.openPath = async (p: string) => {
      g.opened.push(p);
      return "";
    };
  });
  await clickMenu(app, "File", "Back Up Now");
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.length), { timeout: 20_000 })
    .toBe(1);
  const { boxes, opened } = await app.evaluate(() => globalThis as unknown as { boxes: { message: string; detail: string; buttons: string[] }[]; opened: string[] });
  expect(boxes).toHaveLength(1);
  expect(boxes[0].message).toBe("Backed up");
  expect(boxes[0].detail).toMatch(/^Saved in Backups as auto-.+\.db\./);
  expect(boxes[0].buttons).toEqual(["OK", "Show Backups"]);
  const real = (p: string) => fs.realpathSync(p);
  expect(real(opened[0])).toBe(real(path.join(userData, "backups")));
  const made = fs.readdirSync(path.join(userData, "backups")).filter((n) => /^auto-.*\.db$/.test(n));
  expect(made).toHaveLength(1);
  const snap = new DatabaseSync(path.join(userData, "backups", made[0]), { readOnly: true });
  try {
    const contents = (snap.prepare("SELECT content FROM mindmaps").all() as { content: string }[]).map((r) => r.content);
    expect(contents.some((c) => c.includes("ဒါလည်း backed up"))).toBe(true);
  } finally {
    snap.close();
  }

  // …and Keyboard Shortcuts on the dashboard too.
  await page.goto(`${origin}/dashboard`);
  await clickMenu(app, "Help", "Keyboard Shortcuts");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Show Backups / Open Data Folder open the right folders.
  await clickMenu(app, "File", "Show Backups");
  await clickMenu(app, "File", "Open Data Folder");
  await expect
    .poll(async () =>
      (await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.slice(1))).map(real),
    )
    .toEqual([real(path.join(userData, "backups")), real(userData)]);

  if (process.platform === "darwin") {
    // A reload starts clean, even if the page never said so (e.g. it crashed while edited).
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)!.setDocumentEdited(true), mainId);
    await page.reload();
    await expect.poll(() => edited(app)).toBe(false);

    // Only the app's own page may set the dot: a page from elsewhere with the same
    // bridge is ignored.
    const foreign = await app.evaluate(async ({ BrowserWindow }, preload) => {
      const w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, preload } });
      await w.loadURL("data:text/html,<script>window.mindmapDesktop.setDocumentEdited(true)</script>");
      await new Promise((r) => setTimeout(r, 500));
      const result = w.isDocumentEdited();
      w.destroy();
      return result;
    }, path.join(ROOT, "electron/preload.js"));
    expect(foreign).toBe(false);
  }

  await quit(app);
});
