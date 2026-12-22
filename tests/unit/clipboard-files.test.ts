import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Attachment } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ storage: {} }));

import { copyAttachmentsInto, copyAttachmentsSchema } from "@/lib/mindmap/attachments";

function world() {
  let seq = 0;
  const rows = new Map<string, Attachment>();
  const files = new Map<string, Buffer>();
  const add = (id: string, mindmapId: string, withFile = true) => {
    rows.set(id, { id, mindmapId, nodeId: "old", name: `${id}.png`, url: "", size: 3, mimeType: "image/png", createdAt: new Date() });
    if (withFile) files.set(id, Buffer.from(id));
  };
  const db = {
    attachment: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] }; mindmapId: { in: string[] } } }) =>
        [...rows.values()].filter((a) => where.id.in.includes(a.id) && where.mindmapId.in.includes(a.mindmapId)),
      ),
      create: vi.fn(async ({ data }: { data: Omit<Attachment, "id" | "createdAt"> }) => {
        const row = { ...data, id: `copy${++seq}`, createdAt: new Date() } as Attachment;
        rows.set(row.id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Attachment> }) => {
        const row = { ...rows.get(where.id)!, ...data };
        rows.set(where.id, row);
        return row;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => rows.delete(where.id)),
    },
  };
  const store = {
    save: vi.fn(async (key: string, buf: Buffer) => void files.set(key, buf)),
    read: vi.fn(async (key: string) => {
      const f = files.get(key);
      if (!f) throw new Error("missing file");
      return f;
    }),
    delete: vi.fn(async (key: string) => void files.delete(key)),
  };
  return { rows, files, add, deps: { db: db as never, store: store as never } };
}

describe("copying files for pasted ideas", () => {
  let w: ReturnType<typeof world>;
  beforeEach(() => {
    w = world();
    w.add("mine", "m1");
    w.add("other-map", "m2");
    w.add("strangers", "m9");
    w.add("no-file", "m1", false);
  });

  it("copies each file onto the target map for its new idea, with its own file and address", async () => {
    const out = await copyAttachmentsInto("m1", ["m1"], [{ attachmentId: "mine", nodeId: "n_new" }], w.deps);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ mindmapId: "m1", nodeId: "n_new", name: "mine.png", url: `/api/mindmaps/m1/attachments/${out[0].id}` });
    expect(w.files.get(out[0].id)?.toString()).toBe("mine");
  });

  it("only reads files from the maps it was allowed to", async () => {
    const items = [
      { attachmentId: "other-map", nodeId: "n1" },
      { attachmentId: "strangers", nodeId: "n2" },
    ];
    expect(await copyAttachmentsInto("m1", ["m1"], items, w.deps)).toEqual([]);
    const allowed = await copyAttachmentsInto("m1", ["m1", "m2"], items, w.deps);
    expect(allowed.map((a) => a.name)).toEqual(["other-map.png"]);
  });

  it("a file that's gone is skipped (its half-made copy removed); the rest still copy", async () => {
    const out = await copyAttachmentsInto(
      "m1",
      ["m1"],
      [
        { attachmentId: "no-file", nodeId: "n1" },
        { attachmentId: "mine", nodeId: "n2" },
      ],
      w.deps,
    );
    expect(out.map((a) => a.nodeId)).toEqual(["n2"]);
    expect([...w.rows.values()].filter((r) => r.nodeId === "n1")).toEqual([]);
  });

  it("requests are checked: at least one file, at most 200, ids of sane length", () => {
    expect(copyAttachmentsSchema.safeParse({ items: [] }).success).toBe(false);
    const many = Array.from({ length: 201 }, (_, i) => ({ attachmentId: `a${i}`, nodeId: "n" }));
    expect(copyAttachmentsSchema.safeParse({ items: many }).success).toBe(false);
    expect(copyAttachmentsSchema.safeParse({ items: [{ attachmentId: "x".repeat(101), nodeId: "n" }] }).success).toBe(false);
    expect(copyAttachmentsSchema.safeParse({ items: [{ attachmentId: "a", nodeId: "n" }] }).success).toBe(true);
  });
});
