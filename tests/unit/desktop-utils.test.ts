import { createRequire } from "node:module";
import { describe, it, expect, vi } from "vitest";

// electron/ is plain CommonJS (loaded by Electron directly), so load it with Node's require.
const require = createRequire(import.meta.url);
const utils = require("../../electron/desktop-utils.js") as {
  PORT_RANGE_START: number;
  PORT_RANGE_SIZE: number;
  pickInitialPort: (randomInt: (n: number) => number) => number;
  resolvePort: (
    saved: unknown,
    deps: { isPortFree: (p: number) => Promise<boolean>; getFreePort: () => Promise<number>; randomInt: (n: number) => number },
  ) => Promise<{ port: number; changed: boolean }>;
  backupStamp: (d: Date) => string;
  backupsToDelete: (names: string[], keep?: number) => string[];
  clampBounds: (
    saved: { x: number; y: number; width: number; height: number } | null,
    areas: { x: number; y: number; width: number; height: number }[],
  ) => { x: number; y: number; width: number; height: number } | null;
  classifyNavigation: (url: string, origin: string) => "allow" | "external" | "deny";
};

describe("port selection", () => {
  it("first run picks a port in the dynamic range", () => {
    expect(utils.pickInitialPort(() => 0)).toBe(49152);
    expect(utils.pickInitialPort((n) => n - 1)).toBe(49152 + utils.PORT_RANGE_SIZE - 1);
  });

  it("keeps the saved port when it is free", async () => {
    const result = await utils.resolvePort(51000, {
      isPortFree: async () => true,
      getFreePort: async () => 1234,
      randomInt: () => 0,
    });
    expect(result).toEqual({ port: 51000, changed: false });
  });

  it("falls back to a free port (and reports the change) when the saved one is busy", async () => {
    const getFreePort = vi.fn(async () => 50111);
    const result = await utils.resolvePort(51000, { isPortFree: async () => false, getFreePort, randomInt: () => 0 });
    expect(result).toEqual({ port: 50111, changed: true });
  });

  it("chooses and reports a new port when none was saved", async () => {
    const result = await utils.resolvePort(undefined, {
      isPortFree: async () => true,
      getFreePort: async () => 1,
      randomInt: () => 7,
    });
    expect(result).toEqual({ port: 49159, changed: true });
  });
});

describe("launch backups", () => {
  it("timestamps are safe folder names on Windows", () => {
    expect(utils.backupStamp(new Date("2026-12-19T10:20:30.456Z"))).toBe("2026-12-19T10-20-30-456Z");
  });

  it("keeps only the newest five launch backups and ignores other folders", () => {
    const names = [
      "launch-2026-12-10T00-00-00-000Z",
      "launch-2026-12-11T00-00-00-000Z",
      "launch-2026-12-12T00-00-00-000Z",
      "launch-2026-12-13T00-00-00-000Z",
      "launch-2026-12-14T00-00-00-000Z",
      "launch-2026-12-15T00-00-00-000Z",
      "launch-2026-12-16T00-00-00-000Z",
      "manual-keep-me",
    ];
    expect(utils.backupsToDelete(names, 5)).toEqual([
      "launch-2026-12-11T00-00-00-000Z",
      "launch-2026-12-10T00-00-00-000Z",
    ]);
  });
});

describe("clampBounds", () => {
  const screen = [{ x: 0, y: 25, width: 1512, height: 920 }];

  it("returns saved bounds that are already on screen", () => {
    expect(utils.clampBounds({ x: 100, y: 100, width: 1200, height: 800 }, screen)).toEqual({
      x: 100,
      y: 100,
      width: 1200,
      height: 800,
    });
  });

  it("drops bounds from a monitor that is no longer connected", () => {
    expect(utils.clampBounds({ x: 3000, y: 100, width: 1200, height: 800 }, screen)).toBeNull();
  });

  it("shrinks oversized windows and pulls them fully on screen", () => {
    expect(utils.clampBounds({ x: 900, y: 30, width: 2000, height: 1400 }, screen)).toEqual({
      x: 0,
      y: 25,
      width: 1512,
      height: 920,
    });
  });

  it("enforces the minimum size", () => {
    expect(utils.clampBounds({ x: 10, y: 40, width: 200, height: 100 }, screen)).toMatchObject({
      width: 900,
      height: 600,
    });
  });
});

describe("classifyNavigation", () => {
  const origin = "http://127.0.0.1:51000";
  it("keeps the app's own pages inside the window", () => {
    expect(utils.classifyNavigation("http://127.0.0.1:51000/mindmap/abc", origin)).toBe("allow");
  });
  it("sends web and mail links to the default apps", () => {
    expect(utils.classifyNavigation("https://www.imf.org/en/Data", origin)).toBe("external");
    expect(utils.classifyNavigation("mailto:someone@example.com", origin)).toBe("external");
  });
  it("denies file:, javascript: and garbage", () => {
    expect(utils.classifyNavigation("file:///etc/passwd", origin)).toBe("deny");
    expect(utils.classifyNavigation("javascript:alert(1)", origin)).toBe("deny");
    expect(utils.classifyNavigation("not a url", origin)).toBe("deny");
  });
});

describe("menu bar (2b-17)", () => {
  type Item = {
    role?: string;
    label?: string;
    type?: string;
    accelerator?: string;
    registerAccelerator?: boolean;
    checked?: boolean;
    click?: (item?: { checked: boolean }) => void;
    submenu?: Item[];
  };
  const { appMenuTemplate, isAppSender } = require("../../electron/desktop-utils.js") as {
    appMenuTemplate: (
      platform: string,
      actions: Record<string, (...args: never[]) => void>,
      state?: { automaticUpdates?: boolean },
    ) => Item[];
    isAppSender: (url: unknown, origin: string | null) => boolean;
  };
  const actions = () => ({
    newMap: vi.fn(),
    backUpNow: vi.fn(),
    showBackups: vi.fn(),
    openDataFolder: vi.fn(),
    keyboardShortcuts: vi.fn(),
    checkForUpdates: vi.fn(),
    setAutomaticUpdates: vi.fn(),
  });
  const top = (menu: Item[]) => menu.map((m) => m.role ?? m.label);
  const sub = (menu: Item[], name: string) => menu.find((m) => (m.role ?? m.label) === name)!.submenu!;
  const roles = (items: Item[]) => items.map((i) => i.role ?? i.label ?? i.type);

  it("macOS: the app menu, File, Electron's Edit/View/Window menus, Help", () => {
    const menu = appMenuTemplate("darwin", actions());
    expect(top(menu)).toEqual(["appMenu", "File", "Edit", "viewMenu", "windowMenu", "help"]);
    // Electron's own macOS Edit menu, item for item: text boxes need these.
    expect(roles(sub(menu, "Edit"))).toEqual([
      "undo", "redo", "separator", "cut", "copy", "paste", "pasteAndMatchStyle", "delete", "selectAll",
      "separator", "Speech",
    ]);
    expect(roles(sub(sub(menu, "Edit"), "Speech"))).toEqual(["startSpeaking", "stopSpeaking"]);
    expect(roles(sub(menu, "File"))).toEqual([
      "New Map", "separator", "Back Up Now", "Show Backups", "Open Data Folder", "separator", "close",
    ]);
  });

  it("Windows and Linux: no app menu; File ends with Quit; Electron's Edit items", () => {
    for (const platform of ["win32", "linux"]) {
      const menu = appMenuTemplate(platform, actions());
      expect(top(menu)).toEqual(["File", "Edit", "viewMenu", "windowMenu", "help"]);
      expect(roles(sub(menu, "Edit"))).toEqual([
        "undo", "redo", "separator", "cut", "copy", "paste", "delete", "separator", "selectAll",
      ]);
      expect(sub(menu, "File").at(-1)).toEqual({ role: "quit" });
    }
  });

  it("Undo and Redo only show their keys (the page handles them); the rest keep theirs", () => {
    for (const platform of ["darwin", "win32"]) {
      const edit = sub(appMenuTemplate(platform, actions()), "Edit");
      for (const item of edit) {
        const pageHandled = item.role === "undo" || item.role === "redo";
        expect(item.registerAccelerator).toBe(pageHandled ? false : undefined);
      }
    }
  });

  it("each item calls its own action; New Map is ⌘N / Ctrl+N", () => {
    const a = actions();
    const menu = appMenuTemplate("darwin", a);
    const file = sub(menu, "File");
    const pick = (label: string) => file.find((i) => i.label === label)!;
    expect(pick("New Map").accelerator).toBe("CmdOrCtrl+N");
    pick("New Map").click!();
    pick("Back Up Now").click!();
    pick("Show Backups").click!();
    pick("Open Data Folder").click!();
    const help = sub(menu, "help");
    expect(roles(help)).toEqual(["Keyboard Shortcuts", "separator", "Check for Updates…", "Check for Updates Automatically"]);
    help[0].click!();
    help[2].click!();
    help[3].click!({ checked: false });
    for (const fn of Object.values(a)) expect(fn).toHaveBeenCalledTimes(1);
    expect(a.setAutomaticUpdates).toHaveBeenCalledWith(false);
  });

  it("Help ▸ Check for Updates Automatically: a tick box showing whether it's on (on unless turned off) — 3-2", () => {
    const box = (state?: { automaticUpdates?: boolean }) => sub(appMenuTemplate("win32", actions(), state), "help")[3];
    expect(box()).toMatchObject({ type: "checkbox", checked: true });
    expect(box({ automaticUpdates: false }).checked).toBe(false);
    expect(box({ automaticUpdates: true }).checked).toBe(true);
  });

  it("IPC is believed only from the app's own page", () => {
    const origin = "http://127.0.0.1:41234";
    expect(isAppSender("http://127.0.0.1:41234/mindmap/abc", origin)).toBe(true);
    expect(isAppSender("http://127.0.0.1:41235/mindmap/abc", origin)).toBe(false);
    expect(isAppSender("https://example.com/", origin)).toBe(false);
    expect(isAppSender("file:///Applications/Mindmap.app/loading.html", origin)).toBe(false);
    expect(isAppSender("not a url", origin)).toBe(false);
    expect(isAppSender(undefined, origin)).toBe(false);
    expect(isAppSender("http://127.0.0.1:41234/", null)).toBe(false);
    // A local page (origin "null") never counts, even against a "null" origin.
    expect(isAppSender("file:///Applications/Mindmap.app/loading.html", "null")).toBe(false);
    expect(isAppSender("data:text/html,hi", "null")).toBe(false);
  });
});
