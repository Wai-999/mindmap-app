import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

import { daysLeftInTrash, TRASH_RETENTION_MS } from "@/lib/mindmap/trash-days";

const auth = vi.fn();
const getOwnedMindmap = vi.fn();
const mindmapUpdate = vi.fn();
const attachmentFindMany = vi.fn();
const mindmapDeleteMany = vi.fn();
const storageDelete = vi.fn();

// Hoisted above the imports below, same pattern as liveblocks-auth.test.ts.
vi.mock("@/lib/auth", () => ({ auth: (...args: unknown[]) => auth(...args) }));
vi.mock("@/lib/permissions", () => ({
  getOwnedMindmap: (...args: unknown[]) => getOwnedMindmap(...args),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    mindmap: {
      update: (...args: unknown[]) => mindmapUpdate(...args),
      deleteMany: (...args: unknown[]) => mindmapDeleteMany(...args),
    },
    attachment: { findMany: (...args: unknown[]) => attachmentFindMany(...args) },
  },
}));
vi.mock("@/lib/storage", () => ({ storage: { delete: (...args: unknown[]) => storageDelete(...args) } }));

const { DELETE } = await import("@/app/api/mindmaps/[id]/route");
const { POST: RESTORE } = await import("@/app/api/mindmaps/[id]/restore/route");
const { deleteMindmapForever, purgeExpiredTrash, resetTrashPurgeThrottle } = await import("@/lib/mindmap/trash");

const req = (url = "http://x/api/mindmaps/m1") => ({ nextUrl: new URL(url) }) as unknown as NextRequest;
const params = { params: Promise.resolve({ id: "m1" }) };
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  for (const f of [auth, getOwnedMindmap, mindmapUpdate, attachmentFindMany, mindmapDeleteMany, storageDelete]) f.mockReset();
  auth.mockResolvedValue({ user: { id: "u1" } });
  attachmentFindMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }]);
  mindmapDeleteMany.mockResolvedValue({ count: 1 });
  storageDelete.mockResolvedValue(undefined);
  resetTrashPurgeThrottle();
});

describe("DELETE /api/mindmaps/[id]", () => {
  it("moves the map to Recently deleted: sets deletedAt only (updatedAt untouched), removes nothing", async () => {
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", deletedAt: null });
    const res = await DELETE(req(), params);
    expect(res.status).toBe(200);
    expect(getOwnedMindmap).toHaveBeenCalledWith("u1", "m1", { includeDeleted: true });
    expect(mindmapUpdate).toHaveBeenCalledTimes(1);
    const { data } = mindmapUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(Object.keys(data)).toEqual(["deletedAt"]);
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(mindmapDeleteMany).not.toHaveBeenCalled();
    expect(storageDelete).not.toHaveBeenCalled();
  });

  it("deleting an already-deleted map keeps its first date (the 30 days don't restart)", async () => {
    const first = new Date("2026-12-01T00:00:00Z");
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", deletedAt: first });
    const body = await (await DELETE(req(), params)).json();
    expect(mindmapUpdate).not.toHaveBeenCalled();
    expect(JSON.stringify(body)).toContain(first.toISOString());
  });

  it("?permanent=1 removes it for good: the row, then each stored file", async () => {
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", deletedAt: new Date() });
    const order: string[] = [];
    mindmapDeleteMany.mockImplementation(async () => (order.push("row"), { count: 1 }));
    storageDelete.mockImplementation(async (id: string) => void order.push(`file ${id}`));
    const res = await DELETE(req("http://x/api/mindmaps/m1?permanent=1"), params);
    expect(res.status).toBe(200);
    expect(mindmapDeleteMany).toHaveBeenCalledWith({ where: { id: "m1" } });
    expect(order).toEqual(["row", "file a1", "file a2"]);
    expect(mindmapUpdate).not.toHaveBeenCalled();
  });

  it("someone else's map, or none: 404 and nothing changes", async () => {
    getOwnedMindmap.mockResolvedValue(null);
    expect((await DELETE(req("http://x/api/mindmaps/m1?permanent=1"), params)).status).toBe(404);
    expect(mindmapUpdate).not.toHaveBeenCalled();
    expect(mindmapDeleteMany).not.toHaveBeenCalled();
    auth.mockResolvedValue(null);
    expect((await DELETE(req(), params)).status).toBe(401);
  });
});

describe("POST /api/mindmaps/[id]/restore", () => {
  it("clears deletedAt", async () => {
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", deletedAt: new Date() });
    expect((await RESTORE(req(), params)).status).toBe(200);
    expect(getOwnedMindmap).toHaveBeenCalledWith("u1", "m1", { includeDeleted: true });
    expect(mindmapUpdate).toHaveBeenCalledWith({ where: { id: "m1" }, data: { deletedAt: null } });
  });

  it("a map in use: nothing to do; not yours: 404", async () => {
    getOwnedMindmap.mockResolvedValue({ id: "m1", ownerId: "u1", deletedAt: null });
    expect((await RESTORE(req(), params)).status).toBe(200);
    expect(mindmapUpdate).not.toHaveBeenCalled();
    getOwnedMindmap.mockResolvedValue(null);
    expect((await RESTORE(req(), params)).status).toBe(404);
  });
});

describe("removing for good", () => {
  it("a map that's already gone: false, no files touched", async () => {
    mindmapDeleteMany.mockResolvedValue({ count: 0 });
    expect(await deleteMindmapForever("m1")).toBe(false);
    expect(storageDelete).not.toHaveBeenCalled();
  });

  it("a file that can't be removed doesn't stop the rest", async () => {
    storageDelete.mockRejectedValueOnce(new Error("disk")).mockResolvedValue(undefined);
    expect(await deleteMindmapForever("m1")).toBe(true);
    expect(storageDelete).toHaveBeenCalledTimes(2);
  });

  it("the 30-day purge takes only this owner's maps deleted more than 30 days ago, at most hourly", async () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    const findMany = vi.fn().mockResolvedValue([{ id: "old1" }, { id: "old2" }]);
    const db = {
      mindmap: { findMany, deleteMany: mindmapDeleteMany },
      attachment: { findMany: attachmentFindMany },
    } as never;
    const store = { delete: storageDelete } as never;

    expect(await purgeExpiredTrash("u1", { db, store, now })).toBe(2);
    expect(findMany).toHaveBeenCalledWith({
      where: { ownerId: "u1", deletedAt: { lt: new Date(now - TRASH_RETENTION_MS) } },
      select: { id: true },
    });
    expect(mindmapDeleteMany.mock.calls.map((c) => c[0])).toEqual([{ where: { id: "old1" } }, { where: { id: "old2" } }]);

    // Within the hour: skipped. After it: runs again.
    expect(await purgeExpiredTrash("u1", { db, store, now: now + 10 * 60 * 1000 })).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(1);
    await purgeExpiredTrash("u1", { db, store, now: now + 61 * 60 * 1000 });
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it("days left: 30 on the day it's deleted, counting down, never below 0", () => {
    const deleted = Date.parse("2026-12-01T09:00:00Z");
    expect(daysLeftInTrash(new Date(deleted), deleted)).toBe(30);
    expect(daysLeftInTrash(new Date(deleted).toISOString(), deleted + 29.5 * DAY)).toBe(1);
    expect(daysLeftInTrash(new Date(deleted), deleted + 31 * DAY)).toBe(0);
  });
});
