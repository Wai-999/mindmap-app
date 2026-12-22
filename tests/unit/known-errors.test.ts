import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

import { knownErrorResponse, withKnownErrors } from "@/lib/api-response";

// 3w-5a: a check and a write are two steps, so another request can land in between (two
// tabs, a double click). The loser of that race used to get a bare 500.

const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError(`code ${code}`, { code, clientVersion: "6" });
const bodyOf = async (res: Response) => (await res.json()) as { error: string };

describe("knownErrorResponse", () => {
  it("a unique value taken in the meantime: 409", async () => {
    const res = knownErrorResponse(prismaError("P2002"), { conflict: "A tag with that name already exists" })!;
    expect(res.status).toBe(409);
    expect((await bodyOf(res)).error).toBe("A tag with that name already exists");
    expect((await bodyOf(knownErrorResponse(prismaError("P2002"))!)).error).toMatch(/try again/);
  });

  it("the row was gone: 404, in the route's own words", async () => {
    const res = knownErrorResponse(prismaError("P2025"), { notFound: "Folder not found" })!;
    expect(res.status).toBe(404);
    expect((await bodyOf(res)).error).toBe("Folder not found");
    expect((await bodyOf(knownErrorResponse(prismaError("P2025"))!)).error).toBe("Not found");
  });

  it("what it belongs to was gone: 404 — its own words, else the route's", async () => {
    expect((await bodyOf(knownErrorResponse(prismaError("P2003"), { notFound: "Mindmap not found", parentGone: "Folder not found" })!)).error).toBe("Folder not found");
    expect((await bodyOf(knownErrorResponse(prismaError("P2003"), { notFound: "Mindmap not found" })!)).error).toBe("Mindmap not found");
    expect(knownErrorResponse(prismaError("P2003"))!.status).toBe(404);
  });

  it("anything else stays a real failure", () => {
    expect(knownErrorResponse(prismaError("P2034"))).toBeNull(); // a write conflict: not ours to explain
    expect(knownErrorResponse(new Error("P2002"))).toBeNull();
    expect(knownErrorResponse({ code: "P2002" })).toBeNull();
    expect(knownErrorResponse(undefined)).toBeNull();
  });
});

describe("withKnownErrors", () => {
  it("passes the request through and the answer back", async () => {
    const handler = vi.fn(async (a: string, b: number) => new Response(`${a}${b}`, { status: 201 }));
    const res = await withKnownErrors(handler)("x", 1);
    expect(handler).toHaveBeenCalledWith("x", 1);
    expect(res.status).toBe(201);
    expect(await res.text()).toBe("x1");
  });

  it("answers a known error, and lets any other error through", async () => {
    const res = await withKnownErrors(async () => Promise.reject(prismaError("P2025")), { notFound: "Tag not found" })();
    expect(res.status).toBe(404);
    const boom = new Error("disk full");
    await expect(withKnownErrors(async () => Promise.reject(boom))()).rejects.toBe(boom);
  });
});

// The races, through real routes.
const auth = vi.fn();
const getOwnedMindmap = vi.fn();
const db = {
  user: { findUnique: vi.fn(), create: vi.fn() },
  mindmap: { create: vi.fn(), update: vi.fn() },
  folder: { findUnique: vi.fn(), delete: vi.fn() },
};
vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => auth(...a) }));
vi.mock("@/lib/permissions", () => ({ getOwnedMindmap: (...a: unknown[]) => getOwnedMindmap(...a) }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/password", () => ({ hashPassword: async () => "hash" }));

function req(body: unknown) {
  const text = JSON.stringify(body);
  return {
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? "application/json" : n.toLowerCase() === "x-forwarded-for" ? `ip-${Math.random()}` : null) },
    json: async () => JSON.parse(text),
    text: async () => text,
  } as unknown as NextRequest;
}

describe("the races, through the routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.mockResolvedValue({ user: { id: "u1" } });
  });

  it("two sign-ups with one email at once: the second is told the account exists", async () => {
    const { POST } = await import("@/app/api/register/route");
    db.user.findUnique.mockResolvedValue(null); // both checked before either was made
    db.user.create.mockRejectedValue(prismaError("P2002"));
    const res = await POST(req({ name: "ဝေယံ", email: "a@example.com", password: "long enough 123" }));
    expect(res.status).toBe(409);
    expect((await bodyOf(res)).error).toBe("An account with this email already exists.");
  });

  it("a folder deleted in another tab a moment earlier: 404, not 500", async () => {
    const { DELETE } = await import("@/app/api/folders/[id]/route");
    db.folder.findUnique.mockResolvedValue({ id: "f1", ownerId: "u1" });
    db.folder.delete.mockRejectedValue(prismaError("P2025"));
    const res = await DELETE(req({}), { params: Promise.resolve({ id: "f1" }) });
    expect(res.status).toBe(404);
    expect((await bodyOf(res)).error).toBe("Folder not found");
  });

  it("a map moved into a folder that was just deleted: 'Folder not found'", async () => {
    const { PATCH } = await import("@/app/api/mindmaps/[id]/move/route");
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1" });
    db.folder.findUnique.mockResolvedValue({ id: "f1", ownerId: "u1" });
    db.mindmap.update.mockRejectedValue(prismaError("P2003"));
    const res = await PATCH(req({ folderId: "f1" }), { params: Promise.resolve({ id: "m1" }) });
    expect(res.status).toBe(404);
    expect((await bodyOf(res)).error).toBe("Folder not found");
  });

  it("any other database failure is still a failure", async () => {
    const { DELETE } = await import("@/app/api/folders/[id]/route");
    db.folder.findUnique.mockResolvedValue({ id: "f1", ownerId: "u1" });
    db.folder.delete.mockRejectedValue(new Error("connection lost"));
    await expect(DELETE(req({}), { params: Promise.resolve({ id: "f1" }) })).rejects.toThrow("connection lost");
  });
});

// Every route that changes something answers these races — a new one can't forget to.
describe("every write route is wrapped", () => {
  // No Prisma writes of their own: Auth.js's, the Liveblocks sign-in, the desktop backup.
  const NOT_WRITES = ["auth/[...nextauth]/route.ts", "liveblocks-auth/route.ts", "local/backup/route.ts"];
  const api = join(process.cwd(), "src/app/api");
  const routes = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? routes(path) : name === "route.ts" ? [path] : [];
    });

  it("no POST / PATCH / PUT / DELETE handler goes without withKnownErrors", () => {
    const bare = routes(api)
      .filter((path) => !NOT_WRITES.includes(relative(api, path)))
      .flatMap((path) =>
        [...readFileSync(path, "utf8").matchAll(/^export (?:async function|const) (POST|PATCH|PUT|DELETE)\b(.*)$/gm)]
          .filter(([, , rest]) => !rest.startsWith(" = withKnownErrors("))
          .map(([, method]) => `${method} ${relative(api, path)}`),
      );
    expect(bare).toEqual([]);
  });
});
