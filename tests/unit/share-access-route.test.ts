import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

// 3w-3: what a share link allows right now, for a visitor's open tab — no map content.
const resolveShareAccess = vi.fn();
vi.mock("@/lib/permissions", () => ({ resolveShareAccess: (...a: unknown[]) => resolveShareAccess(...a) }));
// 3w-5b: every shared route asks its allowance first (shared-rate-limit.ts).
const limitSharedRequest = vi.fn((...args: unknown[]) => (void args, null as Response | null));
vi.mock("@/lib/share/shared-rate-limit", () => ({ limitSharedRequest: (...a: unknown[]) => limitSharedRequest(...a) }));
const { GET } = await import("@/app/api/shared/[token]/access/route");

const request = new Request("http://localhost/api/shared/tok/access") as unknown as NextRequest;
const call = () => GET(request, { params: Promise.resolve({ token: "tok" }) });

describe("GET /api/shared/[token]/access", () => {
  beforeEach(() => {
    resolveShareAccess.mockReset();
    limitSharedRequest.mockClear();
  });

  it("working: what it allows, and nothing of the map", async () => {
    resolveShareAccess.mockResolvedValue({ ok: true, permission: "VIEW", mindmap: { content: "secret" }, shareLink: {} });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ permission: "VIEW" });
    expect(resolveShareAccess).toHaveBeenCalledWith("tok");
  });

  it("turned off or expired: 410; unknown or its map deleted: 404", async () => {
    resolveShareAccess.mockResolvedValue({ ok: false, reason: "expired" });
    expect((await call()).status).toBe(410);
    resolveShareAccess.mockResolvedValue({ ok: false, reason: "not_found" });
    expect((await call()).status).toBe(404);
  });

  it("over its allowance: refused before the link is even looked up (3w-5b)", async () => {
    limitSharedRequest.mockReturnValueOnce(new Response(null, { status: 429 }));
    expect((await call()).status).toBe(429);
    expect(limitSharedRequest).toHaveBeenCalledWith(request, "read");
    expect(resolveShareAccess).not.toHaveBeenCalled();
  });
});
