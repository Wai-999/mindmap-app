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
  expect(bar.find((m) => m.label === "Help")!.items.map((i) => i.label)).toEqual([
    "Keyboard Shortcuts",
    "",
    "Check for Updates…",
    "Check for Updates Automatically",
  ]);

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

// 3-2: the update check, through the real main process. GitHub, the message boxes and
// "open in the browser" are replaced inside the test app, so nothing leaves the
// computer. (An unpackaged run never checks by itself; only the menu asks here.)
test("Help ▸ updates: asks GitHub, offers a newer version, Download opens only its link, Skip and the switch are kept", async () => {
  const { app, page } = await launch();
  const BASE = "https://github.com/Wai-999/mindmap-app/releases";
  const config = () => JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf8"));
  // What the app keeps there besides updates (its port, its own secret, …), before any update setting.
  const before = config();

  const helpItem = (label: string) =>
    app.evaluate(({ Menu }, l) => {
      const item = Menu.getApplicationMenu()!.items.find((i) => i.label === "Help")!.submenu!.items.find((i) => i.label === l)!;
      return { type: item.type, checked: item.checked };
    }, label);
  expect(await helpItem("Check for Updates Automatically")).toEqual({ type: "checkbox", checked: true });

  await app.evaluate(({ net, dialog, shell }, base) => {
    type G = { mode: string; answer: number; asked: [string, RequestInit][]; boxes: { message: string; buttons: string[] }[]; external: string[] };
    const g = globalThis as unknown as G;
    Object.assign(g, { mode: "offline", answer: 1, asked: [], boxes: [], external: [] });
    net.fetch = (async (url: string, init: RequestInit) => {
      g.asked.push([url, { method: init?.method, body: init?.body } as RequestInit]);
      if (g.mode === "offline") throw new Error("offline");
      if (g.mode === "none") return new Response("{}", { status: 404 });
      const asset = (name: string) => ({ name, browser_download_url: `${base}/download/v9.9.9/${name}` });
      return new Response(
        JSON.stringify({
          tag_name: "v9.9.9",
          html_url: `${base}/tag/v9.9.9`,
          draft: false,
          prerelease: false,
          assets: [asset("Mindmap-9.9.9-arm64.dmg"), asset("Mindmap-9.9.9-x64.dmg"), asset("Mindmap-Setup-9.9.9.exe")],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof net.fetch;
    dialog.showMessageBox = (async (...args: unknown[]) => {
      g.boxes.push(args[args.length - 1] as G["boxes"][number]);
      return { response: g.answer, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
    shell.openExternal = async (url: string) => {
      g.external.push(url);
    };
  }, BASE);
  type State = { asked: [string, { method?: string; body?: unknown }][]; boxes: { message: string; buttons: string[] }[]; external: string[] };
  const state = () => app.evaluate(() => globalThis as unknown as State);
  const setMode = (mode: string, answer = 1) =>
    app.evaluate((_e, [m, a]) => Object.assign(globalThis, { mode: m, answer: a }), [mode, answer] as const);
  const boxesAfter = async (n: number) => {
    await expect.poll(async () => (await state()).boxes.length).toBe(n);
    return (await state()).boxes;
  };

  // Offline: says so. Nothing remembered as checked.
  await clickMenu(app, "Help", "Check for Updates…");
  expect((await boxesAfter(1))[0].message).toBe("Couldn't check for updates");
  expect(fs.existsSync(path.join(userData, "config.json")) ? config().updates?.lastCheckedAt : undefined).toBeUndefined();

  // No release yet: up to date.
  await setMode("none");
  await clickMenu(app, "Help", "Check for Updates…");
  expect((await boxesAfter(2))[1].message).toBe("Mindmap is up to date");
  expect(typeof config().updates.lastCheckedAt).toBe("number");

  // A newer one: Download opens this computer's download, and only that.
  await setMode("newer", 0);
  await clickMenu(app, "Help", "Check for Updates…");
  const offer = (await boxesAfter(3))[2];
  expect(offer.message).toBe("Mindmap 9.9.9 is available");
  expect(offer.buttons).toEqual(["Download", "Later", "Skip This Version"]);
  const download = `${BASE}/download/v9.9.9/Mindmap-9.9.9-${process.platform === "win32" ? "Setup" : process.arch}`;
  await expect.poll(async () => (await state()).external).toHaveLength(1);
  expect((await state()).external[0].startsWith(download)).toBe(true);
  // Every request was a plain GET of the public releases API: no body, nothing about the person.
  for (const [url, init] of (await state()).asked) {
    expect(url).toBe("https://api.github.com/repos/Wai-999/mindmap-app/releases/latest");
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
  }

  // The page's toast: shows the version only; its Download opens the link the main
  // process checked — not one sent along with the message.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:update", { version: "9.9.9", url: "https://evil.example/" });
  });
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Mindmap 9.9.9 is available" });
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Download" }).click();
  await expect.poll(async () => (await state()).external).toHaveLength(2);
  expect((await state()).external[1]).toBe((await state()).external[0]);
  await expect(toast).toHaveCount(0); // Download closes it

  // Skip this version: remembered, and the toast goes.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send("desktop:update", { version: "9.9.9" });
  });
  await page.locator("[data-sonner-toast]").filter({ hasText: "Mindmap 9.9.9 is available" }).getByRole("button", { name: "Skip this version" }).click();
  await expect.poll(() => config().updates?.skippedVersion).toBe("9.9.9");
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Mindmap 9.9.9 is available" })).toHaveCount(0);

  // Asking by hand still shows a skipped version (Later: nothing opened, still skipped).
  await setMode("newer", 1);
  await clickMenu(app, "Help", "Check for Updates…");
  expect((await boxesAfter(4))[3].message).toBe("Mindmap 9.9.9 is available");
  expect((await state()).external).toHaveLength(2);
  expect(config().updates.skippedVersion).toBe("9.9.9");

  // Check for Updates Automatically: off is kept, and the rest of the settings with it.
  await clickMenu(app, "Help", "Check for Updates Automatically");
  await expect.poll(() => config().updates?.automatic).toBe(false);
  expect(await helpItem("Check for Updates Automatically")).toEqual({ type: "checkbox", checked: false });
  expect(config().updates.skippedVersion).toBe("9.9.9");
  const after = config();
  const others = (c: Record<string, unknown>) => Object.keys(c).filter((k) => k !== "updates").sort();
  expect(others(after)).toEqual(others(before));
  expect(typeof before.port).toBe("number");
  expect(after.port).toBe(before.port);
  expect(after.nextAuthSecret === before.nextAuthSecret).toBe(true); // compared, never printed

  // Only the app's own page can ask for the download.
  const foreign = await app.evaluate(async ({ BrowserWindow }, preload) => {
    const w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, preload } });
    await w.loadURL("data:text/html,<script>window.mindmapDesktop.downloadUpdate();window.mindmapDesktop.skipUpdate()</script>");
    await new Promise((r) => setTimeout(r, 500));
    w.destroy();
    return (globalThis as unknown as State).external.length;
  }, path.join(ROOT, "electron/preload.js"));
  expect(foreign).toBe(2);

  await quit(app);

  // The switch holds after a restart.
  const again = await launch();
  expect(
    await again.app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()!.items.find((i) => i.label === "Help")!.submenu!.items.find((i) => i.label === "Check for Updates Automatically")!.checked,
    ),
  ).toBe(false);
  await quit(again.app);
});
