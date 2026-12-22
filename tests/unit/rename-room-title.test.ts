import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

// 3w-2: a rename on its own (the dashboard's Rename) reaches the map's live room, whose
// own copy of the title the next tab to open the map would otherwise take — and save
// back over the rename.

const auth = vi.fn();
const getOwnedMindmap = vi.fn();
const applyMindmapUpdate = vi.fn();
const isLiveblocksConfigured = vi.fn();
const setRoomTitle = vi.fn();
const client = { mutateStorage: vi.fn() };

vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => auth(...a) }));
vi.mock("@/lib/permissions", () => ({ getOwnedMindmap: (...a: unknown[]) => getOwnedMindmap(...a) }));
vi.mock("@/lib/mindmap/update-content", () => ({ applyMindmapUpdate: (...a: unknown[]) => applyMindmapUpdate(...a) }));
vi.mock("@/lib/liveblocks/config", () => ({
  isLiveblocksConfigured: () => isLiveblocksConfigured(),
  getLiveblocksClient: () => client,
}));
vi.mock("@/lib/liveblocks/room-title", () => ({ setRoomTitle: (...a: unknown[]) => setRoomTitle(...a) }));

const { PATCH } = await import("@/app/api/mindmaps/[id]/route");

function patch(body: unknown) {
  const text = JSON.stringify(body);
  const request = {
    headers: { get: (name: string) => (name.toLowerCase() === "content-type" ? "application/json" : name.toLowerCase() === "content-length" ? String(text.length) : null) },
    json: async () => JSON.parse(text),
    text: async () => text,
  } as unknown as NextRequest;
  return PATCH(request, { params: Promise.resolve({ id: "m1" }) });
}

const content = { nodes: [{ id: "root", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "ခ" } }], edges: [] };

describe("PATCH /api/mindmaps/[id] — the room's title", () => {
  beforeEach(() => {
    auth.mockReset().mockResolvedValue({ user: { id: "u1" } });
    getOwnedMindmap.mockReset().mockResolvedValue({ id: "m1", ownerId: "u1", title: "Old" });
    applyMindmapUpdate.mockReset().mockResolvedValue({ ok: true, updatedAt: "2026-12-21T00:00:00.000Z" });
    isLiveblocksConfigured.mockReset().mockReturnValue(true);
    setRoomTitle.mockReset().mockResolvedValue("set");
  });

  it("a rename on its own: saved, then the room gets it", async () => {
    const res = await patch({ title: "ပွဲ Party" });
    expect(res.status).toBe(200);
    expect(setRoomTitle).toHaveBeenCalledTimes(1);
    expect(setRoomTitle.mock.calls[0]).toEqual([client, "mindmap:m1", "ပွဲ Party"]);
    expect(applyMindmapUpdate.mock.invocationCallOrder[0]).toBeLessThan(setRoomTitle.mock.invocationCallOrder[0]);
  });

  it("the editor's saves (canvas with title) leave the room alone — it got them live", async () => {
    expect((await patch({ title: "ပွဲ Party", content, clientUpdatedAt: "2026-12-21T00:00:00.000Z" })).status).toBe(200);
    expect(setRoomTitle).not.toHaveBeenCalled();
  });

  it("the same title, or no live rooms on this deployment: nothing sent", async () => {
    expect((await patch({ title: "Old" })).status).toBe(200);
    isLiveblocksConfigured.mockReturnValue(false);
    expect((await patch({ title: "New" })).status).toBe(200);
    expect(setRoomTitle).not.toHaveBeenCalled();
  });

  it("a rename that wasn't saved doesn't reach the room", async () => {
    applyMindmapUpdate.mockResolvedValue({ ok: false, content, updatedAt: "2026-12-21T00:00:00.000Z" });
    expect((await patch({ title: "New" })).status).toBe(409);
    getOwnedMindmap.mockResolvedValue(null);
    expect((await patch({ title: "New" })).status).toBe(404);
    expect(setRoomTitle).not.toHaveBeenCalled();
  });

  it("the room not taking it doesn't fail the rename", async () => {
    setRoomTitle.mockResolvedValue("failed");
    expect((await patch({ title: "New" })).status).toBe(200);
  });
});
