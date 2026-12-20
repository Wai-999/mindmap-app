// Brings an existing desktop library up to the database schema this build ships with,
// before the local server starts. Without it, a new build whose Prisma schema gained a
// column would open an old mindmap.db and fail on the first query that touches it.
//
// Plain CommonJS like main.js. Uses Node's built-in SQLite (node:sqlite, checked to
// work in Electron 43's Node 24 runtime), so no extra dependency is bundled.
//
// What it does, in order:
//   1. Reads which migrations the library has (Prisma's own _prisma_migrations table)
//      and which this build ships (prisma/local/migrations, bundled as a resource).
//   2. If the library has a migration this build doesn't know, it was opened by a
//      NEWER Mindmap. It refuses and changes nothing, so the newer data stays intact.
//   3. If nothing is missing, it does nothing (the common case: a quick read).
//   4. Otherwise it first copies the whole library to backups/pre-migrate-<version>.db,
//      then applies each missing migration.sql in name order. Each one runs in its own
//      transaction together with its _prisma_migrations row (same id/checksum format
//      Prisma writes). A failing migration is rolled back entirely, and the error says
//      where the backup is.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

class MigrationError extends Error {
  /**
   * @param {"newer" | "failed"} kind
   * @param {string} message
   * @param {{ backupPath?: string | null, migration?: string, unknown?: string[] }} [details]
   */
  constructor(kind, message, details = {}) {
    super(message);
    this.name = "MigrationError";
    this.kind = kind;
    this.backupPath = details.backupPath ?? null;
    this.migration = details.migration ?? null;
    this.unknown = details.unknown ?? [];
  }
}

const MIGRATIONS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

/** Migration folder names this build ships, oldest first (Prisma names sort by time). */
function listMigrations(migrationsDir) {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(migrationsDir, d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();
}

/** Pure: what's missing from the library, and what in it this build doesn't know. */
function planMigrations(applied, available) {
  const availableSet = new Set(available);
  const appliedSet = new Set(applied);
  return {
    unknown: applied.filter((name) => !availableSet.has(name)),
    pending: available.filter((name) => !appliedSet.has(name)),
  };
}

/** backups/pre-migrate-<version>.db, or with a time suffix if that name is taken. */
function backupPathFor(backupsDir, appVersion, now) {
  const base = `pre-migrate-${String(appVersion).replace(/[^\w.-]/g, "_")}`;
  const plain = path.join(backupsDir, `${base}.db`);
  if (!fs.existsSync(plain)) return plain;
  return path.join(backupsDir, `${base}-${now().toISOString().replace(/[:.]/g, "-")}.db`);
}

function tableExists(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/**
 * @returns {{ applied: string[], backupPath: string | null }}
 * @throws {MigrationError}
 */
function migrateDatabase({
  dbPath,
  migrationsDir,
  backupsDir,
  appVersion,
  now = () => new Date(),
  sqlite = require("node:sqlite"),
}) {
  const available = listMigrations(migrationsDir);
  // Foreign keys off for this connection: Prisma's SQLite table rebuilds expect it
  // (their own `PRAGMA foreign_keys=OFF` lines are no-ops inside a transaction).
  // Integrity is checked explicitly before each commit instead.
  const db = new sqlite.DatabaseSync(dbPath, { enableForeignKeyConstraints: false });
  try {
    const hasTable = tableExists(db, "_prisma_migrations");
    const applied = hasTable
      ? db
          .prepare(
            "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
          )
          .all()
          .map((row) => row.migration_name)
      : [];

    const { unknown, pending } = planMigrations(applied, available);
    if (unknown.length > 0) {
      throw new MigrationError(
        "newer",
        `This library was last opened by a newer version of Mindmap (it has ${unknown.join(", ")}).`,
        { unknown },
      );
    }
    if (pending.length === 0) return { applied: [], backupPath: null };

    fs.mkdirSync(backupsDir, { recursive: true });
    const backupPath = backupPathFor(backupsDir, appVersion, now);
    // VACUUM INTO writes a consistent, compact copy through SQLite itself.
    db.prepare("VACUUM INTO ?").run(backupPath);

    const done = [];
    for (const name of pending) {
      const sql = fs.readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      const startedAt = now().getTime();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!hasTable && done.length === 0) db.exec(MIGRATIONS_TABLE_SQL);
        db.exec(sql);
        const violations = db.prepare("PRAGMA foreign_key_check").all();
        if (violations.length > 0) {
          throw new Error(`${violations.length} broken reference(s) after the change`);
        }
        db.prepare(
          `INSERT INTO _prisma_migrations
             (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, 1)`,
        ).run(crypto.randomUUID(), checksum, now().getTime(), name, startedAt);
        db.exec("COMMIT");
        done.push(name);
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Already rolled back by SQLite itself.
        }
        throw new MigrationError("failed", `Couldn't update the library (${name}): ${err.message}`, {
          backupPath,
          migration: name,
        });
      }
    }
    return { applied: done, backupPath };
  } finally {
    db.close();
  }
}

module.exports = { MigrationError, listMigrations, planMigrations, migrateDatabase };
