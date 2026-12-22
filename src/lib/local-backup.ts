import { promises as fs } from "fs";
import path from "path";

// Running backups for the desktop app (the W1.2 launch backups copy the file before
// the server opens it; these run while it's open, so they must go through SQLite).
// Each one is a `VACUUM INTO` snapshot — a consistent copy even mid-write, unlike a
// raw file copy of a live database (https://www.sqlite.org/howtocorrupt.html).

export const AUTO_BACKUP_PREFIX = "auto-";
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;

export function autoBackupName(date: Date): string {
  return `${AUTO_BACKUP_PREFIX}${date.toISOString().replace(/[:.]/g, "-")}.db`;
}

/** The time in an auto-backup name, or null for any other file. */
export function parseAutoBackupTime(name: string): number | null {
  const m = /^auto-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-\d+)?\.db$/.exec(name);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
  return Number.isNaN(t) ? null : t;
}

/**
 * Keeps the newest backup of each of the 7 most recent days that have one, plus the
 * newest of each of the 4 most recent weeks. Files that aren't auto-backups (launch
 * and pre-migrate backups, the attachments folder) are never returned.
 */
export function autoBackupsToDelete(names: string[], { days = 7, weeks = 4 } = {}): string[] {
  const dated = names
    .map((name) => ({ name, t: parseAutoBackupTime(name) }))
    .filter((b): b is { name: string; t: number } => b.t !== null)
    .sort((a, b) => b.t - a.t);
  const keep = new Set<string>();
  const pick = (bucketOf: (t: number) => number, limit: number) => {
    const seen = new Set<number>();
    for (const b of dated) {
      const bucket = bucketOf(b.t);
      if (seen.has(bucket)) continue;
      if (seen.size >= limit) break;
      seen.add(bucket);
      keep.add(b.name);
    }
  };
  pick((t) => Math.floor(t / DAY), days);
  pick((t) => Math.floor(t / WEEK), weeks);
  return dated.filter((b) => !keep.has(b.name)).map((b) => b.name);
}

export interface RunBackupOptions {
  backupDir: string;
  attachmentsDir: string | null;
  vacuumInto: (target: string) => Promise<void>;
  now?: Date;
}

export interface BackupResult {
  file: string;
  bytes: number;
  removed: string[];
  copiedAttachments: number;
}

/**
 * One running backup: snapshot the library, rotate old snapshots, and copy any
 * attachment files the backup folder doesn't have yet (files never change once
 * uploaded, so "new" is enough).
 */
export async function runLocalBackup({ backupDir, attachmentsDir, vacuumInto, now = new Date() }: RunBackupOptions): Promise<BackupResult> {
  await fs.mkdir(backupDir, { recursive: true });
  let target = path.join(backupDir, autoBackupName(now));
  for (let n = 1; await exists(target); n++) {
    target = path.join(backupDir, autoBackupName(now).replace(/\.db$/, `-${n}.db`));
  }
  await vacuumInto(target);
  const { size } = await fs.stat(target);

  const removed = autoBackupsToDelete(await fs.readdir(backupDir));
  for (const name of removed) await fs.rm(path.join(backupDir, name), { force: true });

  let copiedAttachments = 0;
  if (attachmentsDir && (await exists(attachmentsDir))) {
    const into = path.join(backupDir, "attachments");
    await fs.mkdir(into, { recursive: true });
    const have = new Set(await fs.readdir(into));
    for (const name of await fs.readdir(attachmentsDir)) {
      if (have.has(name)) continue;
      const from = path.join(attachmentsDir, name);
      if (!(await fs.stat(from)).isFile()) continue;
      await fs.copyFile(from, path.join(into, name));
      copiedAttachments += 1;
    }
  }
  return { file: target, bytes: size, removed, copiedAttachments };
}

async function exists(p: string): Promise<boolean> {
  return fs.access(p).then(
    () => true,
    () => false,
  );
}

/** The library file behind a `file:` DATABASE_URL, or null (e.g. Postgres). */
export function sqlitePathFromUrl(url: string | undefined): string | null {
  if (!url?.startsWith("file:")) return null;
  return url.slice("file:".length).split("?")[0] || null;
}
