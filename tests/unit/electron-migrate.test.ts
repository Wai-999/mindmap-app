import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

// electron/ is plain CommonJS (loaded by Electron directly), so load it with Node's require.
const require = createRequire(import.meta.url);
// node:sqlite through require too: the project's @types/node (v20) predates its types.
type Statement = { all: (...p: unknown[]) => unknown[]; get: (...p: unknown[]) => unknown };
type DatabaseSync = { exec: (sql: string) => void; prepare: (sql: string) => Statement; close: () => void };
const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
type MigrateResult = { applied: string[]; backupPath: string | null };
type MigrationErrorShape = Error & { kind: "newer" | "failed"; backupPath: string | null; migration: string | null; unknown: string[] };
const { migrateDatabase, planMigrations, listMigrations, MigrationError } = require("../../electron/migrate.js") as {
  migrateDatabase: (o: { dbPath: string; migrationsDir: string; backupsDir: string; appVersion: string; now?: () => Date }) => MigrateResult;
  planMigrations: (applied: string[], available: string[]) => { unknown: string[]; pending: string[] };
  listMigrations: (dir: string) => string[];
  MigrationError: new (...args: unknown[]) => MigrationErrorShape;
};

const ROOT = path.resolve(__dirname, "../..");
const REAL_MIGRATIONS = path.join(ROOT, "prisma/local/migrations");
const TEMPLATE_DB = path.join(ROOT, "prisma/local/template.db");

let tmp: string;
let migrationsDir: string;
let backupsDir: string;
let dbPath: string;

function copyDir(from: string, to: string) {
  fs.cpSync(from, to, { recursive: true });
}

function addMigration(name: string, sql: string) {
  fs.mkdirSync(path.join(migrationsDir, name), { recursive: true });
  fs.writeFileSync(path.join(migrationsDir, name, "migration.sql"), sql);
}

function open(p = dbPath) {
  return new DatabaseSync(p);
}

function columns(db: DatabaseSync, table: string) {
  return (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name);
}

function migrationRows(db: DatabaseSync) {
  return db
    .prepare("SELECT migration_name, checksum, finished_at, applied_steps_count FROM _prisma_migrations ORDER BY migration_name")
    .all() as { migration_name: string; checksum: string; finished_at: number; applied_steps_count: number }[];
}

function schemaOf(p: string) {
  const db = open(p);
  const rows = db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations' ORDER BY name")
    .all();
  db.close();
  return rows;
}

/** A library as an up-to-date install has it: built from this build's own migrations, with data in it. */
function makeLibrary() {
  migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.0.0-setup" });
  fs.rmSync(backupsDir, { recursive: true, force: true });
  const db = open();
  db.exec(`INSERT INTO users (id, email, name, createdAt, updatedAt) VALUES ('u1', 'local@mindmap.app', 'You', 0, 0)`);
  db.exec(
    `INSERT INTO mindmaps (id, title, content, ownerId, createdAt, updatedAt) VALUES ('m1', 'ငွေကြေးမူဝါဒ Plan', '{"nodes":[],"edges":[]}', 'u1', 0, 0)`,
  );
  db.close();
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mm-migrate-"));
  migrationsDir = path.join(tmp, "migrations");
  backupsDir = path.join(tmp, "backups");
  dbPath = path.join(tmp, "mindmap.db");
  copyDir(REAL_MIGRATIONS, migrationsDir);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("planMigrations", () => {
  it("lists what's missing and what the library has that this build doesn't know", () => {
    expect(planMigrations(["a", "b"], ["a", "b", "c"])).toEqual({ unknown: [], pending: ["c"] });
    expect(planMigrations(["a", "b", "z"], ["a", "b"])).toEqual({ unknown: ["z"], pending: [] });
    expect(planMigrations([], ["a"])).toEqual({ unknown: [], pending: ["a"] });
  });

  it("ships the real migrations in time order", () => {
    const names = listMigrations(REAL_MIGRATIONS);
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect([...names].sort()).toEqual(names);
  });
});

describe("migrateDatabase (C42-B)", () => {
  it("builds a new library from the real migrations with Prisma-format rows", () => {
    const result = migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" });
    const names = listMigrations(migrationsDir);
    expect(result.applied).toEqual(names);
    const db = open();
    const rows = migrationRows(db);
    db.close();
    expect(rows.map((r) => r.migration_name)).toEqual(names);
    for (const row of rows) {
      const sql = fs.readFileSync(path.join(migrationsDir, row.migration_name, "migration.sql"));
      expect(row.checksum).toBe(createHash("sha256").update(sql).digest("hex"));
      expect(row.applied_steps_count).toBe(1);
      expect(typeof row.finished_at).toBe("number");
    }
  });

  it.skipIf(!fs.existsSync(TEMPLATE_DB))("produces exactly the schema Prisma's own migrate deploy does (template.db)", () => {
    migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" });
    expect(schemaOf(dbPath)).toEqual(schemaOf(TEMPLATE_DB));
  });

  it("an up-to-date library: does nothing, makes no backup", () => {
    makeLibrary();
    const before = fs.readFileSync(dbPath);
    expect(migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" })).toEqual({ applied: [], backupPath: null });
    expect(fs.existsSync(backupsDir)).toBe(false);
    expect(fs.readFileSync(dbPath).equals(before)).toBe(true);
  });

  it("an older library: backs up first, applies the new migration, keeps every map; idempotent", () => {
    makeLibrary();
    addMigration("20991231000000_w2_test", `ALTER TABLE "mindmaps" ADD COLUMN "w2Test" TEXT;`);

    const result = migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" });
    expect(result.applied).toEqual(["20991231000000_w2_test"]);
    expect(result.backupPath).toBe(path.join(backupsDir, "pre-migrate-0.1.2.db"));

    const db = open();
    expect(columns(db, "mindmaps")).toContain("w2Test");
    expect(db.prepare("SELECT title FROM mindmaps").all()).toEqual([{ title: "ငွေကြေးမူဝါဒ Plan" }]);
    expect(migrationRows(db).map((r) => r.migration_name)).toContain("20991231000000_w2_test");
    db.close();

    // The backup is the library as it was before: same map, no new column.
    const backup = open(result.backupPath!);
    expect(columns(backup, "mindmaps")).not.toContain("w2Test");
    expect(backup.prepare("SELECT title FROM mindmaps").all()).toEqual([{ title: "ငွေကြေးမူဝါဒ Plan" }]);
    backup.close();

    expect(migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" })).toEqual({ applied: [], backupPath: null });
  });

  it("a library from a NEWER build: refuses and changes nothing", () => {
    makeLibrary();
    const db = open();
    db.exec(
      `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES ('x', 'c', 1, '20991231000000_from_the_future', 1, 1)`,
    );
    db.close();
    const before = fs.readFileSync(dbPath);

    let error: MigrationErrorShape | undefined;
    try {
      migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" });
    } catch (e) {
      error = e as MigrationErrorShape;
    }
    expect(error).toBeInstanceOf(MigrationError);
    expect(error!.kind).toBe("newer");
    expect(error!.unknown).toEqual(["20991231000000_from_the_future"]);
    expect(fs.readFileSync(dbPath).equals(before)).toBe(true);
    expect(fs.existsSync(backupsDir)).toBe(false);
  });

  it("a failing migration is rolled back entirely; earlier ones stay; the error names the backup", () => {
    makeLibrary();
    addMigration("20991230000000_ok", `ALTER TABLE "mindmaps" ADD COLUMN "fine" TEXT;`);
    addMigration(
      "20991231000000_broken",
      `ALTER TABLE "mindmaps" ADD COLUMN "halfway" TEXT;\nALTER TABLE "no_such_table" ADD COLUMN "x" TEXT;`,
    );

    let error: MigrationErrorShape | undefined;
    try {
      migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" });
    } catch (e) {
      error = e as MigrationErrorShape;
    }
    expect(error?.kind).toBe("failed");
    expect(error?.migration).toBe("20991231000000_broken");
    expect(error?.backupPath && fs.existsSync(error.backupPath)).toBe(true);

    const db = open();
    const cols = columns(db, "mindmaps");
    expect(cols).toContain("fine");
    expect(cols).not.toContain("halfway");
    const names = migrationRows(db).map((r) => r.migration_name);
    expect(names).toContain("20991230000000_ok");
    expect(names).not.toContain("20991231000000_broken");
    expect(db.prepare("SELECT count(*) AS n FROM mindmaps").get()).toEqual({ n: 1 });
    db.close();
  });

  it("a migration that would break references is refused (foreign-key check before commit)", () => {
    makeLibrary();
    addMigration("20991231000000_orphan", `INSERT INTO mindmaps (id, title, content, ownerId, createdAt, updatedAt) VALUES ('m2', 't', '{}', 'nobody', 0, 0);`);
    expect(() => migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.1.2" })).toThrow(/broken reference/);
    const db = open();
    expect(db.prepare("SELECT count(*) AS n FROM mindmaps").get()).toEqual({ n: 1 });
    db.close();
  });

  it("never overwrites an earlier pre-migrate backup of the same version", () => {
    makeLibrary();
    fs.mkdirSync(backupsDir);
    fs.writeFileSync(path.join(backupsDir, "pre-migrate-0.1.2.db"), "earlier");
    addMigration("20991231000000_w2_test", `ALTER TABLE "mindmaps" ADD COLUMN "w2Test" TEXT;`);
    const result = migrateDatabase({
      dbPath,
      migrationsDir,
      backupsDir,
      appVersion: "0.1.2",
      now: () => new Date("2026-12-20T10:00:00.000Z"),
    });
    expect(fs.readFileSync(path.join(backupsDir, "pre-migrate-0.1.2.db"), "utf8")).toBe("earlier");
    expect(path.basename(result.backupPath!)).toBe("pre-migrate-0.1.2-2026-12-20T10-00-00-000Z.db");
  });

  it("3w-5c: accounts from before email confirmation count as confirmed; new ones start unconfirmed", () => {
    const later = "20261222000000_add_email_verified";
    const parked = path.join(tmp, later);
    fs.renameSync(path.join(migrationsDir, later), parked);
    migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.2.0" }); // a library from before
    let db = open();
    db.exec(`INSERT INTO users (id, email, name, createdAt, updatedAt) VALUES ('u1', 'local@mindmap.app', 'You', 1766275200000, 1766275200000)`);
    db.close();

    fs.renameSync(parked, path.join(migrationsDir, later));
    const result = migrateDatabase({ dbPath, migrationsDir, backupsDir, appVersion: "0.3.0" });
    expect(result.applied).toEqual([later]);
    db = open();
    expect(db.prepare("SELECT emailVerified, createdAt FROM users WHERE id = 'u1'").get()).toEqual({
      emailVerified: 1766275200000,
      createdAt: 1766275200000,
    });
    db.exec(`INSERT INTO users (id, email, createdAt, updatedAt) VALUES ('u2', 'new@example.com', 0, 0)`);
    expect(db.prepare("SELECT emailVerified FROM users WHERE id = 'u2'").get()).toEqual({ emailVerified: null });
    db.close();
  });
});
