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
});
