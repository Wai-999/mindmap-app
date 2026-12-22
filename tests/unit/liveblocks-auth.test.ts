import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const auth = vi.fn();
const getOwnedMindmap = vi.fn();
const resolveShareAccess = vi.fn();
const rateLimit = vi.fn();
const isLiveblocksConfigured = vi.fn();
const allow = vi.fn();
const authorize = vi.fn();
const prepareSession = vi.fn();
const fillRoomOnce = vi.fn();

// Hoisted above the route import by Vitest's transform, same pattern as
// permissions.test.ts's Prisma mock.
vi.mock("@/lib/auth", () => ({ auth: (...args: unknown[]) => auth(...args) }));
vi.mock("@/lib/permissions", () => ({
  getOwnedMindmap: (...args: unknown[]) => getOwnedMindmap(...args),
  resolveShareAccess: (...args: unknown[]) => resolveShareAccess(...args),
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: (...args: unknown[]) => rateLimit(...args) }));
vi.mock("@/lib/liveblocks/fill-room", () => ({ fillRoomOnce: (...args: unknown[]) => fillRoomOnce(...args) }));
vi.mock("@/lib/liveblocks/config", () => ({
  isLiveblocksConfigured: () => isLiveblocksConfigured(),
  getLiveblocksClient: () => ({ prepareSession }),
}));

const { POST } = await import("@/app/api/liveblocks-auth/route");
const { encodeContent, CONTENT_FORMAT_VERSION } = await import("@/lib/mindmap/content-codec");

function makeRequest(body: unknown): NextRequest {
  return {
    headers: { get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : "127.0.0.1") },
    json: async () => body,
  } as unknown as NextRequest;
}

describe("POST /api/liveblocks-auth", () => {
  beforeEach(() => {
    auth.mockReset();
    getOwnedMindmap.mockReset();
    resolveShareAccess.mockReset();
    rateLimit.mockReset().mockReturnValue(true);
    isLiveblocksConfigured.mockReset().mockReturnValue(true);
    allow.mockReset();
    authorize.mockReset().mockResolvedValue({ status: 200, body: '{"token":"t"}' });
    fillRoomOnce.mockReset().mockResolvedValue("filled");
    prepareSession.mockReset().mockReturnValue({
      FULL_ACCESS: ["*:write"],
      READ_ACCESS: ["*:read"],
      allow,
      authorize,
    });
  });

  it("returns 404 when Liveblocks isn't configured on this deployment", async () => {
    isLiveblocksConfigured.mockReturnValue(false);
    const res = await POST(makeRequest({ room: "mindmap:m1" }));
    expect(res.status).toBe(404);
    expect(prepareSession).not.toHaveBeenCalled();
  });

  it("rate-limits before doing anything else", async () => {
    rateLimit.mockReturnValue(false);
    const res = await POST(makeRequest({ room: "mindmap:m1" }));
    expect(res.status).toBe(429);
  });

  it("grants FULL_ACCESS to the owner via session", async () => {
    auth.mockResolvedValue({ user: { id: "u1" } });
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1" });

    const res = await POST(makeRequest({ room: "mindmap:m1" }));

    expect(res.status).toBe(200);
    expect(prepareSession).toHaveBeenCalledWith("u1");
    expect(allow).toHaveBeenCalledWith("mindmap:m1", ["*:write"]);
  });

  it("returns 404 when the session user doesn't own the mindmap", async () => {
    auth.mockResolvedValue({ user: { id: "u1" } });
    getOwnedMindmap.mockResolvedValue(null);

    const res = await POST(makeRequest({ room: "mindmap:m1" }));
    expect(res.status).toBe(404);
  });

  it("grants READ_ACCESS for a VIEW share token, logged out", async () => {
    auth.mockResolvedValue(null);
    resolveShareAccess.mockResolvedValue({
      ok: true,
      mindmap: { id: "m1" },
      permission: "VIEW",
    });

    const res = await POST(makeRequest({ room: "mindmap:m1", token: "tok" }));

    expect(res.status).toBe(200);
    expect(allow).toHaveBeenCalledWith("mindmap:m1", ["*:read"]);
  });

  it("grants FULL_ACCESS for an EDIT share token, logged out", async () => {
    auth.mockResolvedValue(null);
    resolveShareAccess.mockResolvedValue({
      ok: true,
      mindmap: { id: "m1" },
      permission: "EDIT",
    });

    const res = await POST(makeRequest({ room: "mindmap:m1", token: "tok" }));

    expect(res.status).toBe(200);
    expect(allow).toHaveBeenCalledWith("mindmap:m1", ["*:write"]);
  });

  // 3w-4: two visitors on one link are two people — each browser says which it is.
  it("a visitor's browser id goes into their room id; without one, as before", async () => {
    auth.mockResolvedValue(null);
    resolveShareAccess.mockResolvedValue({ ok: true, mindmap: { id: "m1" }, permission: "EDIT" });
    expect((await POST(makeRequest({ room: "mindmap:m1", token: "tok", guest: "AbC_12-xyz" }))).status).toBe(200);
    expect(prepareSession).toHaveBeenLastCalledWith("anon:tok:AbC_12-xyz");
    await POST(makeRequest({ room: "mindmap:m1", token: "tok" }));
    expect(prepareSession).toHaveBeenLastCalledWith("anon:tok");
  });

  it("a browser id that isn't one is refused", async () => {
    auth.mockResolvedValue(null);
    resolveShareAccess.mockResolvedValue({ ok: true, mindmap: { id: "m1" }, permission: "EDIT" });
    for (const guest of ["a:b", "short", "x".repeat(65)]) {
      expect((await POST(makeRequest({ room: "mindmap:m1", token: "tok", guest }))).status).toBe(400);
    }
    expect(prepareSession).not.toHaveBeenCalled();
  });

  it("an owner is their account, whatever browser id comes along", async () => {
    auth.mockResolvedValue({ user: { id: "u1" } });
    getOwnedMindmap.mockResolvedValue({ id: "m1", title: "t", content: "" });
    await POST(makeRequest({ room: "mindmap:m1", guest: "AbC_12-xyz" }));
    expect(prepareSession).toHaveBeenLastCalledWith("u1");
  });

  it("returns 404 when the share token resolves to a different mindmap than the room", async () => {
    auth.mockResolvedValue(null);
    resolveShareAccess.mockResolvedValue({
      ok: true,
      mindmap: { id: "some-other-mindmap" },
      permission: "EDIT",
    });

    const res = await POST(makeRequest({ room: "mindmap:m1", token: "tok" }));
    expect(res.status).toBe(404);
  });

  it("returns 401 when there is neither a session nor a share token", async () => {
    auth.mockResolvedValue(null);
    const res = await POST(makeRequest({ room: "mindmap:m1" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 for a malformed request body", async () => {
    const res = await POST(makeRequest({ notRoom: true }));
    expect(res.status).toBe(400);
  });

  // A new room is filled from the saved map on the server, once, before any tab can
  // enter — tabs filling it themselves could lose an edit (DECISION_LOG #321).
  describe("filling a new room from the saved map", () => {
    const content = {
      nodes: [{ id: "root", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "ခရီး Trip" } }],
      edges: [],
    };
    const stored = () => encodeContent(content as Parameters<typeof encodeContent>[0]);
    const SAVED = new Date("2026-12-21T08:00:00.000Z");

    it("before the owner's token is issued, with the map as the editor opens it", async () => {
      auth.mockResolvedValue({ user: { id: "u1" } });
      getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", title: "ပွဲ Party", content: stored(), updatedAt: SAVED });
      const res = await POST(makeRequest({ room: "mindmap:m1" }));
      expect(res.status).toBe(200);
      expect(fillRoomOnce).toHaveBeenCalledTimes(1);
      const [client, room, filledWith] = fillRoomOnce.mock.calls[0];
      expect(client).toHaveProperty("prepareSession");
      expect(room).toBe("mindmap:m1");
      expect(filledWith.nodes.map((n: { data: { label: string } }) => n.data.label)).toEqual(["ခရီး Trip"]);
      expect(filledWith.edges).toEqual([]);
      expect(filledWith.title).toBe("ပွဲ Party");
      // 3w-1b: and which saved copy it is, so a tab can tell when the room falls behind.
      expect(filledWith.savedAt).toBe("2026-12-21T08:00:00.000Z");
      expect(fillRoomOnce.mock.invocationCallOrder[0]).toBeLessThan(authorize.mock.invocationCallOrder[0]);
    });

    it("for share-link visitors too — a view-only visitor may be the first in the room", async () => {
      for (const permission of ["VIEW", "EDIT"]) {
        fillRoomOnce.mockClear();
        auth.mockResolvedValue(null);
        resolveShareAccess.mockResolvedValue({ ok: true, mindmap: { id: "m1", content: stored(), updatedAt: SAVED }, permission });
        const res = await POST(makeRequest({ room: "mindmap:m1", token: "tok" }));
        expect(res.status).toBe(200);
        expect(fillRoomOnce).toHaveBeenCalledTimes(1);
        expect(fillRoomOnce.mock.calls[0][1]).toBe("mindmap:m1");
      }
    });

    it("a room that couldn't be filled still lets the tab in (it fills it, as before)", async () => {
      fillRoomOnce.mockResolvedValue("failed");
      auth.mockResolvedValue({ user: { id: "u1" } });
      getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", content: stored(), updatedAt: SAVED });
      const res = await POST(makeRequest({ room: "mindmap:m1" }));
      expect(res.status).toBe(200);
      expect(authorize).toHaveBeenCalledTimes(1);
    });

    it("a map this version can't open (saved by a newer one) isn't put in a room", async () => {
      auth.mockResolvedValue({ user: { id: "u1" } });
      getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", content: JSON.stringify({ version: CONTENT_FORMAT_VERSION + 1, content }) });
      const res = await POST(makeRequest({ room: "mindmap:m1" }));
      expect(res.status).toBe(200);
      expect(fillRoomOnce).not.toHaveBeenCalled();
    });

    it("nobody without access fills anything", async () => {
      auth.mockResolvedValue({ user: { id: "u1" } });
      getOwnedMindmap.mockResolvedValue(null);
      expect((await POST(makeRequest({ room: "mindmap:m1" }))).status).toBe(404);
      auth.mockResolvedValue(null);
      resolveShareAccess.mockResolvedValue({ ok: true, mindmap: { id: "other", content: stored(), updatedAt: SAVED }, permission: "EDIT" });
      expect((await POST(makeRequest({ room: "mindmap:m1", token: "tok" }))).status).toBe(404);
      expect((await POST(makeRequest({ room: "mindmap:m1" }))).status).toBe(401);
      expect(fillRoomOnce).not.toHaveBeenCalled();
    });
  });
});
