import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Attachment } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ storage: {} }));

import {
  ATTACHMENT_PURGE_GRACE_MS,
  copyAttachment,
  purgeUnreferencedAttachments,
  resetAttachmentPurgeThrottle,
} from "@/lib/mindmap/attachments";
import { duplicateMindmap } from "@/lib/mindmap/duplicate";
import { encodeContent } from "@/lib/mindmap/content-codec";

const NOW = Date.UTC(2026, 11, 20, 12);
const OLD = new Date(NOW - ATTACHMENT_PURGE_GRACE_MS - 60_000);
const RECENT = new Date(NOW - 60_000);

function content(...nodeIds: string[]) {
  return encodeContent({
    nodes: nodeIds.map((id) => ({ id, type: "mindmapNode" as const, position: { x: 0, y: 0 }, data: { label: id } })),
    edges: [],
  });
}

type MapRow = { id: string; ownerId: string; title: string; content: string; thumbnail: string | null; folderId: string | null; updatedAt: Date; tagIds: string[] };

// In-memory stand-ins for the few Prisma calls these helpers make.
function fakeWorld() {
  let seq = 0;
  const maps = new Map<string, MapRow>();
  const attachments = new Map<string, Attachment>();
  const versions: { mindmapId: string; content: string }[] = [];
  const files = new Map<string, Buffer>();
  const failSaveFor = new Set<string>(); // source ids whose copy fails on save

  const store = {
    save: vi.fn(async (key: string, buf: Buffer) => {
      if ([...failSaveFor].some((src) => files.get(src) === buf)) throw new Error("disk full");
      files.set(key, buf);
    }),
    read: vi.fn(async (key: string) => {
      const f = files.get(key);
      if (!f) throw new Error("missing file");
      return f;
    }),
    delete: vi.fn(async (key: string) => void files.delete(key)),
  };

  const db = {
    attachment: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const all = [...attachments.values()];
        if (typeof where.mindmapId === "string") return all.filter((a) => a.mindmapId === where.mindmapId);
        const lt = (where.createdAt as { lt: Date }).lt;
        const m = where.mindmap as { ownerId: string; updatedAt: { lt: Date } };
        return all.filter((a) => {
          const map = maps.get(a.mindmapId);
          return a.createdAt < lt && map?.ownerId === m.ownerId && map.updatedAt < m.updatedAt.lt;
        });
      }),
      create: vi.fn(async ({ data }: { data: Omit<Attachment, "id" | "createdAt"> }) => {
        const row = { ...data, id: `att${++seq}`, createdAt: new Date(NOW) } as Attachment;
        attachments.set(row.id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Attachment> }) => {
        const row = { ...attachments.get(where.id)!, ...data };
        attachments.set(row.id, row);
        return row;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => attachments.delete(where.id)),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => ({ count: attachments.delete(where.id) ? 1 : 0 })),
    },
    mindmap: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => maps.get(where.id) ?? null),
      create: vi.fn(async ({ data }: { data: Omit<MapRow, "id" | "updatedAt" | "tagIds"> & { tags?: { connect: { id: string }[] } } }) => {
        const { tags, ...rest } = data;
        const row: MapRow = { ...rest, id: `map${++seq}`, updatedAt: new Date(NOW), tagIds: tags?.connect.map((t) => t.id) ?? [] };
        maps.set(row.id, row);
        return row;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        maps.delete(where.id);
        for (const [id, a] of attachments) if (a.mindmapId === where.id) attachments.delete(id); // cascade
      }),
    },
    mindmapVersion: {
      findMany: vi.fn(async ({ where }: { where: { mindmapId: string } }) => versions.filter((v) => v.mindmapId === where.mindmapId)),
    },
    tag: {
      findMany: vi.fn(async ({ where }: { where: { mindmaps: { some: { id: string } } } }) =>
        (maps.get(where.mindmaps.some.id)?.tagIds ?? []).map((id) => ({ id })),
      ),
    },
  };

  function addMap(id: string, nodeIds: string[], extra: Partial<MapRow> = {}) {
    const row: MapRow = { id, ownerId: "u1", title: "Plan", content: content(...nodeIds), thumbnail: null, folderId: null, updatedAt: OLD, tagIds: [], ...extra };
    maps.set(id, row);
    return row;
  }
  function addAttachment(id: string, mindmapId: string, nodeId: string, createdAt = OLD) {
    attachments.set(id, { id, mindmapId, nodeId, name: `${id}.png`, url: `/api/mindmaps/${mindmapId}/attachments/${id}`, size: 3, mimeType: "image/png", createdAt });
    files.set(id, Buffer.from(id));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, store, maps, attachments, versions, files, failSaveFor, addMap, addAttachment };
}

describe("purgeUnreferencedAttachments (lazy, replaces delete-on-save)", () => {
  beforeEach(() => resetAttachmentPurgeThrottle());

  it("keeps files whose node is on the map or in a kept version; removes the rest (row and file)", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["root", "img"]);
    w.versions.push({ mindmapId: "m1", content: content("root", "older-img") });
    w.addAttachment("a-current", "m1", "img");
    w.addAttachment("a-version", "m1", "older-img");
    w.addAttachment("a-gone", "m1", "deleted-long-ago");

    expect(await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW })).toBe(1);
    expect([...w.attachments.keys()].sort()).toEqual(["a-current", "a-version"]);
    expect(w.files.has("a-gone")).toBe(false);
    expect(w.files.has("a-version")).toBe(true);
  });

  it("an image whose node was just deleted survives (undo can bring it back)", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["root"], { updatedAt: RECENT }); // the save that removed the node just happened
    w.addAttachment("a-img", "m1", "img");
    await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW });
    expect(w.attachments.has("a-img")).toBe(true);
    expect(w.files.has("a-img")).toBe(true);
  });

  it("never touches a fresh upload whose node hasn't been saved yet", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["root"]);
    w.addAttachment("a-new", "m1", "not-saved-yet", RECENT);
    await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW });
    expect(w.attachments.has("a-new")).toBe(true);
  });

  it("only looks at the owner's own maps", async () => {
    const w = fakeWorld();
    w.addMap("theirs", ["root"], { ownerId: "u2" });
    w.addAttachment("a-theirs", "theirs", "gone");
    await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW });
    expect(w.attachments.has("a-theirs")).toBe(true);
  });

  it("keeps everything for a map when a version can't be read", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["root"]);
    w.versions.push({ mindmapId: "m1", content: "{not json" });
    w.addAttachment("a-gone", "m1", "gone");
    await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW });
    expect(w.attachments.has("a-gone")).toBe(true);
  });

  it("runs at most once an hour per owner", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["root"]);
    await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW });
    w.addAttachment("a-gone", "m1", "gone");
    expect(await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW + 59 * 60_000 })).toBe(0);
    expect(await purgeUnreferencedAttachments("u1", { db: w.db, store: w.store, now: NOW + 61 * 60_000 })).toBe(1);
  });
});

describe("copyAttachment", () => {
  it("copies the file under a new id with the new map's URL", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["img"]);
    w.addAttachment("a1", "m1", "img");
    const copy = await copyAttachment(w.attachments.get("a1")!, { mindmapId: "m2" }, { db: w.db, store: w.store });
    expect(copy.id).not.toBe("a1");
    expect(copy).toMatchObject({ mindmapId: "m2", nodeId: "img", name: "a1.png", url: `/api/mindmaps/m2/attachments/${copy.id}` });
    expect(w.files.get(copy.id)!.toString()).toBe("a1");
  });

  it("removes the partial copy when the file can't be copied", async () => {
    const w = fakeWorld();
    w.addMap("m1", ["img"]);
    w.addAttachment("a1", "m1", "img");
    w.failSaveFor.add("a1");
    await expect(copyAttachment(w.attachments.get("a1")!, { mindmapId: "m2" }, { db: w.db, store: w.store })).rejects.toThrow("disk full");
    expect([...w.attachments.keys()]).toEqual(["a1"]);
  });
});

describe("duplicateMindmap", () => {
  it("keeps folder and tags and gives the copy its own files (current nodes only)", async () => {
    const w = fakeWorld();
    const src = w.addMap("m1", ["root", "img"], { folderId: "f1", tagIds: ["t1", "t2"], thumbnail: "data:x" });
    w.addAttachment("a-img", "m1", "img");
    w.addAttachment("a-old", "m1", "removed-node");

    const { id } = await duplicateMindmap(src as never, "u1", { db: w.db, store: w.store });
    const copy = w.maps.get(id)!;
    expect(copy).toMatchObject({ title: "Plan (copy)", folderId: "f1", tagIds: ["t1", "t2"], thumbnail: "data:x", content: src.content });
    const copied = [...w.attachments.values()].filter((a) => a.mindmapId === id);
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ nodeId: "img", url: `/api/mindmaps/${id}/attachments/${copied[0].id}` });
    expect(w.files.get(copied[0].id)!.toString()).toBe("a-img");
    // Deleting the copy's file leaves the original's alone.
    await w.store.delete(copied[0].id);
    expect(w.files.has("a-img")).toBe(true);
  });

  it("all or nothing: a failed file copy removes the new map and the files already copied", async () => {
    const w = fakeWorld();
    const src = w.addMap("m1", ["a", "b"]);
    w.addAttachment("a-1", "m1", "a");
    w.addAttachment("a-2", "m1", "b");
    w.failSaveFor.add("a-2");
    await expect(duplicateMindmap(src as never, "u1", { db: w.db, store: w.store })).rejects.toThrow();
    expect([...w.maps.keys()]).toEqual(["m1"]);
    expect([...w.attachments.keys()].sort()).toEqual(["a-1", "a-2"]);
    expect([...w.files.keys()].sort()).toEqual(["a-1", "a-2"]);
  });
});
