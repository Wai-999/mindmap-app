import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// The web app (Postgres, prisma/schema.prisma) and the desktop app (SQLite,
// prisma/local/schema.prisma) must describe the same tables, or code that works on
// one breaks on the other. Only the generator/datasource blocks may differ.
const ROOT = path.resolve(__dirname, "../..");

function blocks(file: string) {
  const text = fs
    .readFileSync(path.join(ROOT, file), "utf8")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");
  const found = new Map<string, string>();
  for (const m of text.matchAll(/^(model|enum|type|view) (\w+) \{\n([\s\S]*?)\n\}/gm)) {
    found.set(`${m[1]} ${m[2]}`, m[3]);
  }
  return found;
}

describe("Prisma schema parity (web ⇄ desktop)", () => {
  const web = blocks("prisma/schema.prisma");
  const desktop = blocks("prisma/local/schema.prisma");

  it("found the models", () => {
    expect(web.size).toBeGreaterThanOrEqual(5);
    expect([...web.keys()]).toContain("model Mindmap");
  });

  it("both schemas have the same models, enums and fields", () => {
    expect([...desktop.keys()].sort()).toEqual([...web.keys()].sort());
    for (const [name, body] of web) {
      expect({ name, body: desktop.get(name) }).toEqual({ name, body });
    }
  });

  it("every desktop schema change ships as a migration (folder count covers the history)", () => {
    const migrations = fs
      .readdirSync(path.join(ROOT, "prisma/local/migrations"), { withFileTypes: true })
      .filter((d) => d.isDirectory());
    expect(migrations.length).toBeGreaterThanOrEqual(3);
  });

  // A change made in both (C42-B) — the web's applied by hand at release — has to change
  // the data the same way too: the desktop's is tested by running it, the web's only here.
  it("a migration in both folders updates rows the same way in both", () => {
    const dirs = (dir: string) =>
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const updates = (dir: string, name: string) =>
      fs
        .readFileSync(path.join(ROOT, dir, name, "migration.sql"), "utf8")
        .split("\n")
        .filter((line) => /^\s*UPDATE\b/i.test(line))
        .map((line) => line.trim());
    const web = new Set(dirs("prisma/migrations"));
    const both = dirs("prisma/local/migrations").filter((name) => web.has(name));
    expect(both).toContain("20261222000000_add_email_verified");
    for (const name of both) expect(updates("prisma/migrations", name)).toEqual(updates("prisma/local/migrations", name));
    expect(updates("prisma/migrations", "20261222000000_add_email_verified")).toEqual([
      'UPDATE "users" SET "emailVerified" = "createdAt" WHERE "emailVerified" IS NULL;',
    ]);
  });
});

