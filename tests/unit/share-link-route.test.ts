import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

// 3w-3: a share link is turned off softly (its row stays) and can be turned back on.

const auth = vi.fn();
const getOwnedMindmap = vi.fn();
const findUnique = vi.fn();
const update = vi.fn();
const remove = vi.fn();

vi.mock("@/lib/auth", () => ({ auth: (...a: unknown[]) => auth(...a) }));
vi.mock("@/lib/permissions", () => ({ getOwnedMindmap: (...a: unknown[]) => getOwnedMindmap(...a) }));
vi.mock("@/lib/prisma", () => ({
  prisma: { shareLink: { findUnique: (...a: unknown[]) => findUnique(...a), update: (...a: unknown[]) => update(...a), delete: (...a: unknown[]) => remove(...a) } },
}));

const announce = vi.fn();
const liveblocksOn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/liveblocks/config", () => ({ isLiveblocksConfigured: () => liveblocksOn.value, getLiveblocksClient: () => "client" }));
vi.mock("@/lib/liveblocks/share-links-changed", () => ({ announceShareLinksChanged: (...a: unknown[]) => announce(...a) }));

const { PATCH, DELETE } = await import("@/app/api/mindmaps/[id]/share/[linkId]/route");

const params = { params: Promise.resolve({ id: "m1", linkId: "l1" }) };
function req(body: unknown) {
  const text = JSON.stringify(body);
  return {
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? "application/json" : null) },
    json: async () => JSON.parse(text),
    text: async () => text,
  } as unknown as NextRequest;
}
const data = () => update.mock.calls[0][0].data;

describe("PATCH /api/mindmaps/[id]/share/[linkId]", () => {
  beforeEach(() => {
    auth.mockReset().mockResolvedValue({ user: { id: "u1" } });
    getOwnedMindmap.mockReset().mockResolvedValue({ id: "m1", ownerId: "u1" });
    findUnique.mockReset().mockResolvedValue({ id: "l1", mindmapId: "m1" });
    update.mockReset().mockResolvedValue({ id: "l1" });
    remove.mockReset();
    announce.mockReset().mockResolvedValue("sent");
    liveblocksOn.value = true;
  });

  it("turning a link off stamps it (the row stays)", async () => {
    expect((await PATCH(req({ revoke: true }), params)).status).toBe(200);
    expect(data().revokedAt).toBeInstanceOf(Date);
    expect(remove).not.toHaveBeenCalled();
  });

  it("turning it back on (Undo) clears the stamp", async () => {
    expect((await PATCH(req({ revoke: false }), params)).status).toBe(200);
    expect(data()).toEqual({ revokedAt: null });
  });

  it("changing what it allows leaves it on", async () => {
    expect((await PATCH(req({ permission: "EDIT" }), params)).status).toBe(200);
    expect(data()).toEqual({ permission: "EDIT" });
  });

  it("only the map's owner, only this map's links", async () => {
    getOwnedMindmap.mockResolvedValue(null);
    expect((await PATCH(req({ revoke: false }), params)).status).toBe(404);
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1" });
    findUnique.mockResolvedValue({ id: "l1", mindmapId: "other" });
    expect((await PATCH(req({ revoke: false }), params)).status).toBe(404);
    auth.mockResolvedValue(null);
    expect((await PATCH(req({ revoke: false }), params)).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  it("anything else is refused", async () => {
    expect((await PATCH(req({ permission: "OWNER" }), params)).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it("DELETE still removes a link outright (kept for anything that uses it)", async () => {
    remove.mockResolvedValue({});
    expect((await DELETE(req({}), params)).status).toBe(200);
    expect(remove).toHaveBeenCalledWith({ where: { id: "l1" } });
  });

  it("anyone with the map open is told its links changed — after the change, on every change", async () => {
    await PATCH(req({ revoke: true }), params);
    expect(announce).toHaveBeenCalledWith("client", "mindmap:m1");
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(announce.mock.invocationCallOrder[0]);
    await PATCH(req({ permission: "VIEW" }), params);
    await PATCH(req({ revoke: false }), params);
    remove.mockResolvedValue({});
    await DELETE(req({}), params);
    expect(announce).toHaveBeenCalledTimes(4);
  });

  it("nothing changed (refused), or no live rooms at all: nobody is told", async () => {
    await PATCH(req({ permission: "OWNER" }), params);
    getOwnedMindmap.mockResolvedValue(null);
    await PATCH(req({ revoke: true }), params);
    await DELETE(req({}), params);
    expect(announce).not.toHaveBeenCalled();
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1" });
    liveblocksOn.value = false;
    await PATCH(req({ revoke: true }), params);
    expect(update).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });
});
