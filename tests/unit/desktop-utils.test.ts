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
