import { createRequire } from "node:module";
import { describe, it, expect, vi } from "vitest";

// 3-2 (C48): the update check's rules (electron/update-check.js) and the preload's
// update channel. electron/ is plain CommonJS, loaded with Node's require.
const require = createRequire(import.meta.url);
type Release = Record<string, unknown>;
const uc = require("../../electron/update-check.js") as {
  RELEASES_API: string;
  CHECK_EVERY_MS: number;
  parseVersion: (t: unknown) => number[] | null;
  compareVersions: (a: number[], b: number[]) => number;
  isReleaseUrl: (u: unknown) => boolean;
  pickUpdate: (
    r: unknown,
    o: { currentVersion: string; skippedVersion?: string | null; platform: string; arch: string },
  ) => { version: string; url: string } | null;
  isCheckDue: (s: unknown, now: number) => boolean;
  fetchLatestRelease: (f: (url: string, init: RequestInit) => Promise<Response>) => Promise<Release | null>;
};

const BASE = "https://github.com/Wai-999/mindmap-app/releases";
const asset = (name: string) => ({ name, browser_download_url: `${BASE}/download/v0.3.0/${name}` });
const release = (extra: Release = {}): Release => ({
  tag_name: "v0.3.0",
  html_url: `${BASE}/tag/v0.3.0`,
  draft: false,
  prerelease: false,
  assets: [asset("Mindmap-0.3.0-arm64.dmg"), asset("Mindmap-Setup-0.3.0.exe"), asset("Mindmap-0.3.0-win.zip")],
  ...extra,
});
const mac = { currentVersion: "0.2.0", platform: "darwin", arch: "arm64" };
const win = { currentVersion: "0.2.0", platform: "win32", arch: "x64" };

describe("versions", () => {
  it("reads v1.2.3 and 1.2.3; nothing else (prereleases, partial, words)", () => {
    expect(uc.parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(uc.parseVersion(" 0.10.0 ")).toEqual([0, 10, 0]);
    for (const bad of ["1.2", "1.2.3-beta.1", "v1.2.3.4", "latest", "", null, undefined, 3]) expect(uc.parseVersion(bad)).toBeNull();
  });

  it("compares by number, not by text (0.10.0 is newer than 0.9.9)", () => {
    expect(uc.compareVersions([0, 10, 0], [0, 9, 9])).toBe(1);
    expect(uc.compareVersions([1, 0, 0], [1, 0, 1])).toBe(-1);
    expect(uc.compareVersions([2, 3, 4], [2, 3, 4])).toBe(0);
  });
});

describe("what's offered", () => {
  it("a newer release: the Mac disk image on a Mac, the installer on Windows", () => {
    expect(uc.pickUpdate(release(), mac)).toEqual({ version: "0.3.0", url: `${BASE}/download/v0.3.0/Mindmap-0.3.0-arm64.dmg` });
    expect(uc.pickUpdate(release(), win)).toEqual({ version: "0.3.0", url: `${BASE}/download/v0.3.0/Mindmap-Setup-0.3.0.exe` });
  });

  it("no installer for this computer: Windows falls back to the zip; otherwise the release page", () => {
    expect(uc.pickUpdate(release({ assets: [asset("Mindmap-0.3.0-win.zip")] }), win)!.url).toBe(`${BASE}/download/v0.3.0/Mindmap-0.3.0-win.zip`);
    expect(uc.pickUpdate(release(), { ...mac, arch: "x64" })!.url).toBe(`${BASE}/tag/v0.3.0`); // no Intel build
    expect(uc.pickUpdate(release({ assets: undefined }), mac)!.url).toBe(`${BASE}/tag/v0.3.0`);
    expect(uc.pickUpdate(release(), { ...mac, platform: "linux" })!.url).toBe(`${BASE}/tag/v0.3.0`);
  });

  it("the same, an older one, a draft, a prerelease: nothing", () => {
    expect(uc.pickUpdate(release({ tag_name: "v0.2.0" }), mac)).toBeNull();
    expect(uc.pickUpdate(release({ tag_name: "v0.1.9" }), mac)).toBeNull();
    expect(uc.pickUpdate(release({ draft: true }), mac)).toBeNull();
    expect(uc.pickUpdate(release({ prerelease: true }), mac)).toBeNull();
    expect(uc.pickUpdate(release({ tag_name: "v0.3.0-beta.1" }), mac)).toBeNull();
    expect(uc.pickUpdate(null, mac)).toBeNull();
    expect(uc.pickUpdate("v9.9.9", mac)).toBeNull();
    // A build that isn't a plain release itself (a test build) is never offered one.
    expect(uc.pickUpdate(release(), { ...mac, currentVersion: "0.3.0-dev" })).toBeNull();
  });

  it("the version skipped isn't offered again; a newer one after it is", () => {
    expect(uc.pickUpdate(release(), { ...mac, skippedVersion: "0.3.0" })).toBeNull();
    expect(uc.pickUpdate(release({ tag_name: "v0.3.1" }), { ...mac, skippedVersion: "0.3.0" })!.version).toBe("0.3.1");
  });

  it("never a link outside this project's releases — a download elsewhere falls back to the page, and a page elsewhere means nothing", () => {
    const evil = (url: string) => release({ assets: [{ name: "Mindmap-0.3.0-arm64.dmg", browser_download_url: url }] });
    for (const url of [
      "https://evil.example/Mindmap-0.3.0-arm64.dmg",
      "http://github.com/Wai-999/mindmap-app/releases/download/v0.3.0/x.dmg",
      "https://github.com/someone-else/mindmap-app/releases/download/v0.3.0/x.dmg",
      "https://github.com@evil.example/Wai-999/mindmap-app/releases/x.dmg",
      "https://user@github.com/Wai-999/mindmap-app/releases/x.dmg",
      "https://github.com/Wai-999/mindmap-app/releases/../../evil/x.dmg",
    ]) {
      expect(uc.pickUpdate(evil(url), mac)!.url).toBe(`${BASE}/tag/v0.3.0`);
    }
    expect(uc.pickUpdate(release({ html_url: "https://evil.example/", assets: [] }), mac)).toBeNull();
    expect(uc.isReleaseUrl("javascript:alert(1)")).toBe(false);
    expect(uc.isReleaseUrl(undefined)).toBe(false);
  });
});

describe("when", () => {
  const DAY = uc.CHECK_EVERY_MS;
  it("once a day: never checked, a day ago → due; sooner → not; the clock went back → due", () => {
    const now = 1_800_000_000_000;
    expect(DAY).toBe(24 * 60 * 60 * 1000);
    expect(uc.isCheckDue({}, now)).toBe(true);
    expect(uc.isCheckDue(undefined, now)).toBe(true);
    expect(uc.isCheckDue({ lastCheckedAt: now - DAY }, now)).toBe(true);
    expect(uc.isCheckDue({ lastCheckedAt: now - DAY + 1 }, now)).toBe(false);
    expect(uc.isCheckDue({ lastCheckedAt: now + 60_000 }, now)).toBe(true);
    expect(uc.isCheckDue({ lastCheckedAt: "garbage" }, now)).toBe(true);
  });

  it("turned off (Help ▸ Check for Updates Automatically): never by itself", () => {
    expect(uc.isCheckDue({ automatic: false }, 1)).toBe(false);
    expect(uc.isCheckDue({ automatic: true }, 1)).toBe(true);
  });
});

describe("asking GitHub", () => {
  const answer = (status: number, body: unknown = {}) =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

  it("a plain GET of the public releases API, with a time limit and nothing about the person", async () => {
    const fetchImpl = vi.fn(async () => answer(200, release()));
    expect(await uc.fetchLatestRelease(fetchImpl)).toMatchObject({ tag_name: "v0.3.0" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/Wai-999/mindmap-app/releases/latest");
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Accept: "application/vnd.github+json", "User-Agent": "Mindmap-desktop" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("no release yet (404): nothing to offer; any other failure throws (tried again later)", async () => {
    expect(await uc.fetchLatestRelease(async () => answer(404))).toBeNull();
    await expect(uc.fetchLatestRelease(async () => answer(403))).rejects.toThrow("403");
    await expect(uc.fetchLatestRelease(async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
  });
});

describe("electron/preload.js update channel", () => {
  type Listener = (event: unknown, ...args: unknown[]) => unknown;
  type Api = {
    onUpdateAvailable: (l: (u: { version: string }) => void) => () => void;
    downloadUpdate: () => void;
    skipUpdate: () => void;
  };
  function loadPreload() {
    const listeners = new Map<string, Listener>();
    const sent: unknown[][] = [];
    let api: Api | undefined;
    const fakeElectron = {
      ipcRenderer: {
        on: (channel: string, l: Listener) => listeners.set(channel, l),
        removeListener: (channel: string) => listeners.delete(channel),
        send: (...args: unknown[]) => sent.push(args),
      },
      contextBridge: { exposeInMainWorld: (_name: string, value: Api) => (api = value) },
    };
    const Module = require("node:module") as { _load: (...a: unknown[]) => unknown };
    const original = Module._load;
    Module._load = function (request: unknown, ...rest: unknown[]) {
      if (request === "electron") return fakeElectron;
      return original.call(this, request, ...rest);
    };
    try {
      const resolved = require.resolve("../../electron/preload.js");
      delete require.cache[resolved];
      require(resolved);
    } finally {
      Module._load = original;
    }
    return { update: listeners.get("desktop:update")!, sent, api: api! };
  }

  it("passes on only the version; held until the page listens; the buttons ask the main process", async () => {
    const { update, sent, api } = loadPreload();
    update({}, { version: "0.3.0", url: "https://evil.example/" }); // before the page listens
    update({}, { version: 7 }); // not a version: dropped
    const heard: unknown[] = [];
    const stop = api.onUpdateAvailable((u) => heard.push(u));
    await new Promise((r) => setTimeout(r, 0));
    expect(heard).toEqual([{ version: "0.3.0" }]); // the URL never reaches the page
    update({}, { version: "0.3.1" });
    expect(heard.at(-1)).toEqual({ version: "0.3.1" });
    stop();
    update({}, { version: "0.3.2" });
    expect(heard).toHaveLength(2);

    api.downloadUpdate();
    api.skipUpdate();
    expect(sent).toEqual([["desktop:update-download"], ["desktop:update-skip"]]);
  });
});
