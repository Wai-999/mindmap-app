import { describe, it, expect, vi } from "vitest";
import JSZip from "jszip";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ storage: {} }));

import { buildLibraryZip, importLibraryZip, LibraryImportError } from "@/lib/export/library-zip";
import { decodeContent, encodeContent } from "@/lib/mindmap/content-codec";
import { parseJsonImport } from "@/lib/export/from-json";

type Map_ = { id: string; ownerId: string; title: string; content: string; folderId: string | null; tagIds: string[]; updatedAt: Date; deletedAt?: Date | null };
type Att = { id: string; mindmapId: string; nodeId: string; name: string; mimeType: string; size: number; url: string; createdAt: Date };

function world() {
  let seq = 0;
  const maps: Map_[] = [];
  const atts: Att[] = [];
  const folders: { id: string; ownerId: string; name: string }[] = [];
  const tags: { id: string; ownerId: string; name: string }[] = [];
  const files = new Map<string, Buffer>();
  const store = {
    save: vi.fn(async (k: string, b: Buffer) => void files.set(k, b)),
    read: vi.fn(async (k: string) => {
      const f = files.get(k);
      if (!f) throw new Error("missing");
      return f;
    }),
    delete: vi.fn(async (k: string) => void files.delete(k)),
  };
  const db = {
    mindmap: {
      findMany: vi.fn(async ({ where }: { where: { ownerId: string; deletedAt?: null } }) =>
        maps
          .filter((m) => m.ownerId === where.ownerId)
          .filter((m) => !("deletedAt" in where) || (m.deletedAt ?? null) === where.deletedAt)
          .map((m) => ({
            ...m,
            folder: folders.find((f) => f.id === m.folderId) ?? null,
            tags: tags.filter((t) => m.tagIds.includes(t.id)),
            attachments: atts.filter((a) => a.mindmapId === m.id),
          })),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const tagSpec = data.tags as { connectOrCreate: { create: { ownerId: string; name: string } }[] } | undefined;
        const tagIds = (tagSpec?.connectOrCreate ?? []).map(({ create }) => {
          const found = tags.find((t) => t.ownerId === create.ownerId && t.name === create.name);
          if (found) return found.id;
          const t = { id: `tag${++seq}`, ...create };
          tags.push(t);
          return t.id;
        });
        const m: Map_ = { id: `map${++seq}`, ownerId: data.ownerId as string, title: data.title as string, content: data.content as string, folderId: (data.folderId as string | null) ?? null, tagIds, updatedAt: new Date() };
        maps.push(m);
        return m;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        maps.splice(maps.findIndex((m) => m.id === where.id), 1);
        for (let i = atts.length - 1; i >= 0; i--) if (atts[i].mindmapId === where.id) atts.splice(i, 1);
      }),
    },
    attachment: {
      create: vi.fn(async ({ data }: { data: Omit<Att, "id" | "createdAt"> }) => {
        const a = { ...data, id: `att${++seq}`, createdAt: new Date() };
        atts.push(a);
        return a;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Att> }) => Object.assign(atts.find((a) => a.id === where.id)!, data)),
    },
    folder: {
      findFirst: vi.fn(async ({ where }: { where: { ownerId: string; name: string } }) => folders.find((f) => f.ownerId === where.ownerId && f.name === where.name) ?? null),
      create: vi.fn(async ({ data }: { data: { ownerId: string; name: string } }) => {
        const f = { id: `folder${++seq}`, ...data };
        folders.push(f);
        return f;
      }),
    },
    tag: {},
  };
  function addMap(ownerId: string, title: string, nodeIds: string[], extra: Partial<Map_> = {}) {
    const m: Map_ = {
      id: `src${++seq}`,
      ownerId,
      title,
      content: encodeContent({ nodes: nodeIds.map((id) => ({ id, type: "mindmapNode" as const, position: { x: 0, y: 0 }, data: { label: `${id} ကျောင်း` } })), edges: [] }),
      folderId: null,
      tagIds: [],
      updatedAt: new Date(),
      ...extra,
    };
    maps.push(m);
    return m;
  }
  function addFile(mindmapId: string, nodeId: string, bytes: string) {
    const a: Att = { id: `file${++seq}`, mindmapId, nodeId, name: "ပုံ.png", mimeType: "image/png", size: bytes.length, url: "", createdAt: new Date() };
    atts.push(a);
    files.set(a.id, Buffer.from(bytes));
    return a;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { db: db as any, store, maps, atts, folders, tags, files, addMap, addFile };
}

async function zipBytes(zip: JSZip) {
  return zip.generateAsync({ type: "nodebuffer" });
}

describe("library zip: export all → import", () => {
  it("round trip: titles, content, folder, tags and files come back as NEW maps", async () => {
    const w = world();
    w.folders.push({ id: "f1", ownerId: "u1", name: "စာမေးပွဲ Exams" });
    w.tags.push({ id: "t1", ownerId: "u1", name: "school" });
    const m1 = w.addMap("u1", "ငွေကြေး / Money", ["root", "img"], { folderId: "f1", tagIds: ["t1"] });
    w.addFile(m1.id, "img", "PNGDATA");
    w.addFile(m1.id, "removed-node", "OLD"); // only in version history: not exported
    w.addMap("u1", "Plain", ["root"]);
    w.addMap("u2", "Someone else's", ["root"]);
    w.addMap("u1", "In Recently deleted", ["root"], { deletedAt: new Date() }); // not exported

    const zip = await buildLibraryZip("u1", { db: w.db, store: w.store });
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    expect(manifest.maps.map((m: { title: string }) => m.title).sort()).toEqual(["Plain", "ငွေကြေး / Money"]);
    // Each map file is the normal single-map export, importable on its own.
    const one = manifest.maps.find((m: { title: string }) => m.title === "Plain");
    expect(parseJsonImport(await zip.file(one.file)!.async("string")).title).toBe("Plain");
    expect(Object.keys(zip.files).filter((n) => n.startsWith("attachments/") && !n.endsWith("/"))).toHaveLength(1);

    const before = w.maps.length;
    const result = await importLibraryZip(await zipBytes(zip), "u1", { db: w.db, store: w.store });
    expect(result.failed).toEqual([]);
    expect(result.imported).toHaveLength(2);
    expect(w.maps.length).toBe(before + 2); // nothing overwritten

    const copy = w.maps.find((m) => m.id === result.imported.find((i) => i.title === "ငွေကြေး / Money")!.id)!;
    expect(decodeContent(copy.content)).toEqual(decodeContent(m1.content));
    expect(copy.folderId).toBe("f1"); // same folder, found by name
    expect(copy.tagIds).toEqual(["t1"]); // same tag, not a duplicate
    const file = w.atts.find((a) => a.mindmapId === copy.id)!;
    expect(file).toMatchObject({ nodeId: "img", name: "ပုံ.png", url: `/api/mindmaps/${copy.id}/attachments/${file.id}` });
    expect(w.files.get(file.id)!.toString()).toBe("PNGDATA");
  });

  it("into another account: folders and tags are created by name", async () => {
    const w = world();
    w.folders.push({ id: "f1", ownerId: "u1", name: "Work" });
    w.tags.push({ id: "t1", ownerId: "u1", name: "urgent" });
    w.addMap("u1", "Plan", ["root"], { folderId: "f1", tagIds: ["t1"] });
    const zip = await buildLibraryZip("u1", { db: w.db, store: w.store });
    const result = await importLibraryZip(await zipBytes(zip), "u9", { db: w.db, store: w.store });
    const copy = w.maps.find((m) => m.id === result.imported[0].id)!;
    expect(w.folders.find((f) => f.id === copy.folderId)).toMatchObject({ ownerId: "u9", name: "Work" });
    expect(w.tags.find((t) => t.id === copy.tagIds[0])).toMatchObject({ ownerId: "u9", name: "urgent" });
  });

  it("imports a plain zip of .mindmap.json files (no manifest)", async () => {
    const w = world();
    const zip = new JSZip();
    zip.file("ideas.mindmap.json", JSON.stringify({ version: 1, title: "Ideas", content: { nodes: [{ id: "r", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "r" } }], edges: [] } }));
    zip.file("__MACOSX/._ideas.mindmap.json", "junk");
    const result = await importLibraryZip(await zipBytes(zip), "u1", { db: w.db, store: w.store });
    expect(result.imported.map((m) => m.title)).toEqual(["Ideas"]);
  });

  it("an oversized file fails only its own map, which leaves nothing behind", async () => {
    const w = world();
    const big = w.addMap("u1", "Big", ["root", "img"]);
    w.addFile(big.id, "img", "x".repeat(11 * 1024 * 1024)); // over the 10MB attachment limit
    w.addMap("u1", "Small", ["root"]);
    const zip = await buildLibraryZip("u1", { db: w.db, store: w.store });
    const fresh = world();
    const result = await importLibraryZip(await zipBytes(zip), "u1", { db: fresh.db, store: fresh.store });
    expect(result.imported.map((m) => m.title)).toEqual(["Small"]);
    expect(result.failed).toEqual([{ title: "Big", reason: expect.stringContaining("too large") }]);
    expect(fresh.maps.map((m) => m.title)).toEqual(["Small"]);
    expect(fresh.atts).toEqual([]);
    expect(fresh.files.size).toBe(0);
  });

  it("refuses something that isn't a zip, or a zip with no maps", async () => {
    const w = world();
    await expect(importLibraryZip(Buffer.from("hello"), "u1", { db: w.db, store: w.store })).rejects.toBeInstanceOf(LibraryImportError);
    const empty = new JSZip();
    empty.file("notes.txt", "hi");
    await expect(importLibraryZip(await zipBytes(empty), "u1", { db: w.db, store: w.store })).rejects.toThrow("No maps found");
  });
});
