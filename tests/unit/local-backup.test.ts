import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, afterEach } from "vitest";

import { autoBackupName, autoBackupsToDelete, parseAutoBackupTime, runLocalBackup, sqlitePathFromUrl } from "@/lib/local-backup";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 20, 12);

describe("auto-backup names", () => {
  it("round-trips the time and ignores other files", () => {
    const name = autoBackupName(new Date(NOW));
    expect(name).toBe("auto-2026-12-20T12-00-00-000Z.db");
    expect(parseAutoBackupTime(name)).toBe(NOW);
    expect(parseAutoBackupTime("auto-2026-12-20T12-00-00-000Z-1.db")).toBe(NOW);
    for (const other of ["launch-2026-12-20T12-00-00-000Z", "pre-migrate-0.1.1.db", "attachments", "auto-notes.txt"]) {
      expect(parseAutoBackupTime(other)).toBeNull();
    }
  });
});

describe("autoBackupsToDelete (7 daily + 4 weekly)", () => {
  it("keeps the newest per day for 7 days and the newest per week for 4 weeks", () => {
    // Two backups a day (06:00 and 18:00) for 60 days.
    const names = Array.from({ length: 60 }, (_, d) => [6, 18].map((h) => autoBackupName(new Date(NOW - d * DAY - (12 - h) * 3600_000)))).flat();
    const doomed = new Set(autoBackupsToDelete([...names, "launch-x", "attachments"]));
    const kept = names.filter((n) => !doomed.has(n));
    // 7 daily (the 18:00 one of each of the last 7 days) + up to 4 weekly, some shared.
    for (let d = 0; d < 7; d++) expect(kept).toContain(autoBackupName(new Date(NOW - d * DAY + 6 * 3600_000)));
    expect(kept.length).toBeGreaterThanOrEqual(8);
    expect(kept.length).toBeLessThanOrEqual(11);
    expect(doomed.has("launch-x")).toBe(false);
    expect(doomed.has("attachments")).toBe(false);
    const oldest = Math.min(...kept.map((n) => parseAutoBackupTime(n)!));
    expect(NOW - oldest).toBeLessThan(5 * 7 * DAY);
  });
});

describe("runLocalBackup", () => {
  let dir: string;
  afterEach(async () => {
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  });

  it("snapshots, never overwrites, rotates, and copies only new attachment files", async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "mm-backup-"));
    const backupDir = path.join(dir, "backups");
    const attachmentsDir = path.join(dir, "attachments");
    await fs.mkdir(attachmentsDir);
    await fs.writeFile(path.join(attachmentsDir, "a1"), "one");
    const vacuumInto = async (target: string) => fs.writeFile(target, "snapshot");

    // One auto backup a day for the previous 40 days, and a launch backup folder
    // that rotation must never touch.
    await fs.mkdir(backupDir, { recursive: true });
    for (let d = 1; d <= 40; d++) await fs.writeFile(path.join(backupDir, autoBackupName(new Date(NOW - d * DAY))), "old");
    await fs.mkdir(path.join(backupDir, "launch-2026-12-20T00-00-00-000Z"));

    const first = await runLocalBackup({ backupDir, attachmentsDir, vacuumInto, now: new Date(NOW) });
    expect(path.basename(first.file)).toBe(autoBackupName(new Date(NOW)));
    expect(first.bytes).toBe(8);
    expect(first.copiedAttachments).toBe(1);
    // Today + the 6 previous days stay, plus the newest of each of the 4 newest weeks.
    for (let d = 1; d <= 6; d++) expect(first.removed).not.toContain(autoBackupName(new Date(NOW - d * DAY)));
    expect(first.removed.length).toBeGreaterThanOrEqual(40 - 6 - 4);
    expect(first.removed).toContain(autoBackupName(new Date(NOW - 40 * DAY)));
    const left = (await fs.readdir(backupDir)).filter((n) => n.startsWith("auto-"));
    expect(left.length).toBe(41 - first.removed.length);

    await fs.writeFile(path.join(attachmentsDir, "a2"), "two");
    const second = await runLocalBackup({ backupDir, attachmentsDir, vacuumInto, now: new Date(NOW) });
    expect(path.basename(second.file)).toBe("auto-2026-12-20T12-00-00-000Z-1.db");
    expect(second.copiedAttachments).toBe(1);
    expect((await fs.readdir(path.join(backupDir, "attachments"))).sort()).toEqual(["a1", "a2"]);
    expect(await fs.readdir(backupDir)).toContain("launch-2026-12-20T00-00-00-000Z");
  });
});

describe("sqlitePathFromUrl", () => {
  it("reads file: URLs only", () => {
    expect(sqlitePathFromUrl("file:/Users/x/Library/Application Support/Mindmap/mindmap.db")).toBe(
      "/Users/x/Library/Application Support/Mindmap/mindmap.db",
    );
    expect(sqlitePathFromUrl("file:./dev.db?connection_limit=1")).toBe("./dev.db");
    expect(sqlitePathFromUrl("postgresql://host/db")).toBeNull();
    expect(sqlitePathFromUrl(undefined)).toBeNull();
  });
});
