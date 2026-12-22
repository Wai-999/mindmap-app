import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { forbiddenEntries } from "../../scripts/standalone-check.mjs";

// The packed desktop app ships .next/standalone.tar.gz — a public release hands it to
// anyone. `next build` copies the project's .env into it, and file tracing swept the
// dev database in, so the build now removes them and refuses an archive holding them.
describe("the desktop server archive", () => {
  it("refuses environment files, databases and keys — anywhere in the archive", () => {
    const listing = [
      "./",
      "./server.js",
      "./.env",
      "./.env.local",
      "./.env.production",
      "./prisma/dev.db",
      "./prisma/dev.db-journal",
      "./prisma/local/template.db",
      "./data/app.sqlite",
      "./certs/server.pem",
      "./certs/server.key",
      "./node_modules/next/dist/server/lib/start-server.js",
      "./node_modules/dotenv/lib/main.js",
      "./node_modules/some-lib/environment.js",
      "./.next/static/chunks/main.js",
      "./public/icon.png",
      "./prisma/local/schema.prisma",
    ];
    expect(forbiddenEntries(listing)).toEqual([
      "./.env",
      "./.env.local",
      "./.env.production",
      "./prisma/dev.db",
      "./prisma/dev.db-journal",
      "./prisma/local/template.db",
      "./data/app.sqlite",
      "./certs/server.pem",
      "./certs/server.key",
    ]);
  });

  it("is checked on every desktop build, after .env and the databases are removed and before the archive is used", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../package.json"), "utf8"));
    const steps: string[] = pkg.scripts["electron:prepare"].split(" && ");
    const removeEnv = steps.findIndex((step) => step.startsWith("rm -f .next/standalone/.env .next/standalone/.env.* "));
    // Tracing under Turbopack doesn't honour the excludes below, so the databases it
    // sweeps in are deleted here too.
    for (const db of ["prisma/*.db", "prisma/*.db-journal", "prisma/local/*.db", "prisma/local/*.db-journal"]) {
      expect(steps[removeEnv].split(" ")).toContain(`.next/standalone/${db}`);
    }
    const archive = steps.indexOf("tar -czf .next/standalone.tar.gz -C .next/standalone .");
    const check = steps.indexOf("node scripts/standalone-check.mjs");
    expect(removeEnv).toBeGreaterThan(steps.indexOf("npm run build"));
    expect(archive).toBeGreaterThan(removeEnv);
    expect(check).toBe(archive + 1);
    // Both packers build through electron:prepare.
    expect(pkg.scripts["electron:pack"]).toMatch(/^npm run electron:prepare && /);
    expect(pkg.scripts["electron:pack:win"]).toMatch(/^npm run electron:prepare && /);
  });

  it("tracing is also told to leave the project's databases out (where the bundler honours it)", async () => {
    const config = (await import("../../next.config")).default;
    expect(config.outputFileTracingExcludes?.["*"]).toEqual(expect.arrayContaining(["prisma/**/*.db", "prisma/**/*.db-journal"]));
  });
});
