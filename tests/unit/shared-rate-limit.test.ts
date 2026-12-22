import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// 3w-5b: share links are public — anyone holding one can call these routes without
// signing in. Each kind of request has its own allowance per address, checked before
// any database work, so a flood is turned away cheaply and a classroom isn't.

let limits: typeof import("@/lib/share/shared-rate-limit");
let rate: typeof import("@/lib/rate-limit");
beforeEach(async () => {
  vi.resetModules(); // a fresh set of counters for each test
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));
  rate = await import("@/lib/rate-limit");
  limits = await import("@/lib/share/shared-rate-limit");
});
afterEach(() => vi.useRealTimers());

const from = (ip: string | null) => new Request("http://localhost/api/shared/tok", { headers: ip ? { "x-forwarded-for": ip } : {} });
const spend = (kind: "read" | "save" | "upload", n: number, ip = "1.1.1.1") => {
  for (let i = 0; i < n; i++) expect(limits.limitSharedRequest(from(ip), kind)).toBeNull();
};

describe("limitSharedRequest", () => {
  it("lets requests through up to the allowance, then answers 429 with when to come back", async () => {
    const { limit } = limits.SHARED_LIMITS.save;
    spend("save", limit);
    const refused = limits.limitSharedRequest(from("1.1.1.1"), "save")!;
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("60");
    expect(((await refused.json()) as { error: string }).error).toMatch(/wait a moment/);
    vi.advanceTimersByTime(45_000);
    expect(limits.limitSharedRequest(from("1.1.1.1"), "save")!.headers.get("Retry-After")).toBe("15");
  });

  it("a new window starts afresh", () => {
    spend("save", limits.SHARED_LIMITS.save.limit);
    expect(limits.limitSharedRequest(from("1.1.1.1"), "save")).not.toBeNull();
    vi.advanceTimersByTime(limits.SHARED_LIMITS.save.windowMs + 1);
    expect(limits.limitSharedRequest(from("1.1.1.1"), "save")).toBeNull();
  });

  it("each address and each kind has its own allowance", () => {
    spend("save", limits.SHARED_LIMITS.save.limit);
    expect(limits.limitSharedRequest(from("1.1.1.1"), "save")).not.toBeNull();
    expect(limits.limitSharedRequest(from("2.2.2.2"), "save")).toBeNull(); // someone else
    expect(limits.limitSharedRequest(from("1.1.1.1"), "read")).toBeNull(); // still sees the map
    expect(limits.limitSharedRequest(from("1.1.1.1"), "upload")).toBeNull();
    spend("read", 1, "3.3.3.3");
    expect(limits.limitSharedRequest(from(null), "save")).toBeNull(); // no address: one shared allowance
  });

  it("uploads: their own, smaller allowance, over ten minutes, in their own words", async () => {
    const { limit, windowMs } = limits.SHARED_LIMITS.upload;
    expect(windowMs).toBe(10 * 60_000);
    spend("upload", limit);
    const refused = limits.limitSharedRequest(from("1.1.1.1"), "upload")!;
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("600");
    expect(((await refused.json()) as { error: string }).error).toMatch(/Too many files/);
  });

  it("allowances a person can't reach by using the map, but a script can", () => {
    // Reads: a class of 30 on one network opening a map with 50 pictures at once (1500),
    // plus the link checks. Saves: only the room's saving tab saves, at most every 0.8 s
    // (75 a minute). Uploads: a few big batches of photos in ten minutes.
    expect(limits.SHARED_LIMITS.read.limit).toBeGreaterThanOrEqual(1500 + 30 * 10);
    expect(limits.SHARED_LIMITS.save.limit).toBeGreaterThanOrEqual(2 * 75);
    expect(limits.SHARED_LIMITS.upload.limit).toBeGreaterThanOrEqual(60);
    for (const { limit, windowMs } of Object.values(limits.SHARED_LIMITS)) expect((limit * 1000) / windowMs).toBeLessThanOrEqual(50);
  });
});

describe("checkRateLimit (and rateLimit, unchanged)", () => {
  it("says when the window resets, at least a second", () => {
    expect(rate.checkRateLimit("k", 1, 2_500)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(rate.checkRateLimit("k", 1, 2_500)).toEqual({ allowed: false, retryAfterSeconds: 3 });
    vi.advanceTimersByTime(2_400);
    expect(rate.checkRateLimit("k", 1, 2_500)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    // The window's very last moment still counts as inside it: "come back in 0 s" would
    // send a client straight back to be refused again.
    vi.advanceTimersByTime(100);
    expect(rate.checkRateLimit("k", 1, 2_500)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it("rateLimit answers as it always has", () => {
    expect([1, 2, 3].map(() => rate.rateLimit("login:a@example.com", 2, 1000))).toEqual([true, true, false]);
    vi.advanceTimersByTime(1001);
    expect(rate.rateLimit("login:a@example.com", 2, 1000)).toBe(true);
  });
});

// Every route under /api/shared checks its allowance first — a new one can't forget to.
describe("every shared route is limited", () => {
  const api = join(process.cwd(), "src/app/api/shared");
  const routes = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? routes(path) : name === "route.ts" ? [path] : [];
    });

  it("each handler's first step is limitSharedRequest, of the right kind — and a refusal is answered", () => {
    const expected: Record<string, "read" | "save" | "upload"> = { GET: "read", PATCH: "save", POST: "save", DELETE: "save" };
    const found: string[] = [];
    const wrong: string[] = [];
    for (const path of routes(api)) {
      const source = readFileSync(path, "utf8");
      const rel = relative(api, path);
      for (const match of source.matchAll(/^export (?:async function|const) (GET|POST|PATCH|PUT|DELETE)\b[^\n]*\{\n([^\n]*)\n([^\n]*)/gm)) {
        const [, method, firstLine, secondLine] = match;
        const kind = rel.endsWith("attachments/route.ts") && method === "POST" ? "upload" : rel.endsWith("copy/route.ts") ? "upload" : expected[method];
        found.push(`${method} ${rel}`);
        if (firstLine.trim() !== `const limited = limitSharedRequest(request, "${kind}");`) wrong.push(`${method} ${rel}: ${firstLine.trim()}`);
        if (secondLine.trim() !== "if (limited) return limited;") wrong.push(`${method} ${rel}: then ${secondLine.trim()}`);
      }
    }
    expect(found.length).toBe(9); // the map (3), the link check, the file list + upload, a file + its removal, copying
    expect(wrong).toEqual([]);
  });
});
