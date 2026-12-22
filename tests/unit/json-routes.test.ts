import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// 2b-18: every API route that reads a body reads it with readJsonBody (JSON only) and
// answers its refusal. A new route that calls request.json() itself would quietly
// accept form posts from other sites again — this catches that.

const API = path.resolve(__dirname, "../../src/app/api");

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return routeFiles(p);
    return e.name === "route.ts" ? [p] : [];
  });
}

const routes = routeFiles(API).map((file) => ({
  name: path.relative(API, file),
  source: fs.readFileSync(file, "utf8"),
}));

describe("API routes read JSON only through readJsonBody", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(20);
  });

  it("no route reads a JSON (or text) body by itself", () => {
    const direct = routes.filter((r) => /\b(request|req)\.(json|text)\(\)/.test(r.source));
    expect(direct.map((r) => r.name)).toEqual([]);
  });

  it("only the file uploads read a form — files can't travel as JSON", () => {
    const forms = routes.filter((r) => /\b(request|req)\.formData\(\)/.test(r.source)).map((r) => r.name);
    expect(forms.sort()).toEqual([
      path.join("import", "all", "route.ts"),
      path.join("mindmaps", "[id]", "attachments", "route.ts"),
      path.join("shared", "[token]", "attachments", "route.ts"),
    ]);
  });

  it("every readJsonBody is followed by answering its refusal", () => {
    const offenders: string[] = [];
    let calls = 0;
    for (const r of routes) {
      const lines = r.source.split("\n");
      lines.forEach((line, i) => {
        if (!line.includes("await readJsonBody(")) return;
        calls++;
        if (!/^\s*if \(!read\.ok\) return /.test(lines[i + 1] ?? "")) offenders.push(`${r.name}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    expect(calls).toBe(20); // +1 in 3w-5c: POST /api/verify-email (send the link again)
  });
});
