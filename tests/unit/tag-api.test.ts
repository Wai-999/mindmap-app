import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

import { createTagSchema, setMindmapTagsSchema, updateTagSchema } from "@/lib/validations/organization";

// Manage tags' API (2b-16): PATCH/DELETE /api/tags/[id] — yours only — and the
// dashboard's picture route GET /api/mindmaps/[id]/thumbnail.

const auth = vi.fn();
const tagFindUnique = vi.fn();
const tagUpdate = vi.fn();
const tagDelete = vi.fn();
const mindmapFindMany = vi.fn();
const mindmapFindUnique = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/auth", () => ({ auth: (...args: unknown[]) => auth(...args) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    tag: {
      findUnique: (...args: unknown[]) => tagFindUnique(...args),
      update: (...args: unknown[]) => tagUpdate(...args),
      delete: (...args: unknown[]) => tagDelete(...args),
    },
    mindmap: {
      findMany: (...args: unknown[]) => mindmapFindMany(...args),
      findUnique: (...args: unknown[]) => mindmapFindUnique(...args),
    },
    $transaction: (...args: unknown[]) => transaction(...args),
  },
}));

const { PATCH, DELETE } = await import("@/app/api/tags/[id]/route");
const { GET: THUMBNAIL } = await import("@/app/api/mindmaps/[id]/thumbnail/route");

const tags: Record<string, { id: string; name: string; ownerId: string }> = {
  t1: { id: "t1", name: "Work", ownerId: "u1" },
  t2: { id: "t2", name: "ခရီး", ownerId: "u1" },
  theirs: { id: "theirs", name: "Theirs", ownerId: "u2" },
};
const patch = (body: unknown, type = "application/json") =>
  new Request("http://localhost/api/tags/t1", {
    method: "PATCH",
    headers: { "Content-Type": type },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  for (const f of [auth, tagFindUnique, tagUpdate, tagDelete, mindmapFindMany, mindmapFindUnique, transaction]) f.mockReset();
  auth.mockResolvedValue({ user: { id: "u1" } });
  tagFindUnique.mockImplementation(async ({ where }: { where: { id?: string; ownerId_name?: { ownerId: string; name: string } } }) => {
    if (where.id) return tags[where.id] ?? null;
    const { ownerId, name } = where.ownerId_name!;
    return Object.values(tags).find((t) => t.ownerId === ownerId && t.name === name) ?? null;
  });
  tagUpdate.mockImplementation(async ({ where, data }: { where: { id: string }; data: { name?: string } }) => ({
    id: where.id,
    name: data.name ?? tags[where.id].name,
  }));
  tagDelete.mockResolvedValue({});
  transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
});

describe("PATCH /api/tags/[id] — rename", () => {
  it("renames your tag, in one Unicode form", async () => {
    const res = await PATCH(patch({ name: "  ဦးစီး".normalize("NFD") + " " }), params("t1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tag: { id: "t1", name: "ဦးစီး".normalize("NFC") } });
    expect(tagUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { name: "ဦးစီး".normalize("NFC") }, select: { id: true, name: true } });
  });

  it("the same name: nothing to do", async () => {
    const res = await PATCH(patch({ name: "Work" }), params("t1"));
    expect(res.status).toBe(200);
    expect(tagUpdate).not.toHaveBeenCalled();
  });

  it("a name another tag has: 409 with that tag, so the app can offer to merge", async () => {
    const res = await PATCH(patch({ name: "ခရီး" }), params("t1"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ tag: { id: "t2", name: "ခရီး" } });
    expect(tagUpdate).not.toHaveBeenCalled();
  });

  it("taken in the meantime (unique clash on write): 409", async () => {
    tagUpdate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "6" }));
    const res = await PATCH(patch({ name: "New" }), params("t1"));
    expect(res.status).toBe(409);
  });

  it("other write errors aren't hidden", async () => {
    tagUpdate.mockRejectedValueOnce(new Error("db down"));
    await expect(PATCH(patch({ name: "New" }), params("t1"))).rejects.toThrow("db down");
  });

  it("an empty, too long or mixed body is refused", async () => {
    for (const body of [{ name: "   " }, { name: "x".repeat(51) }, { name: "A", mergeInto: "t2" }, {}, null]) {
      expect((await PATCH(patch(body), params("t1"))).status).toBe(400);
    }
    expect(tagUpdate).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/tags/[id] — merge", () => {
  it("gives every map with it the other tag, then deletes it, together", async () => {
    mindmapFindMany.mockResolvedValue([{ id: "m1" }, { id: "m2" }]);
    const res = await PATCH(patch({ mergeInto: "t2" }), params("t1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tag: { id: "t2", name: "ခရီး" }, merged: 2 });
    expect(mindmapFindMany).toHaveBeenCalledWith({ where: { ownerId: "u1", tags: { some: { id: "t1" } } }, select: { id: true } });
    expect(tagUpdate).toHaveBeenCalledWith({
      where: { id: "t2" },
      data: { mindmaps: { connect: [{ id: "m1" }, { id: "m2" }] } },
    });
    expect(tagDelete).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("not into itself", async () => {
    expect((await PATCH(patch({ mergeInto: "t1" }), params("t1"))).status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("not into someone else's tag, nor one that isn't there", async () => {
    expect((await PATCH(patch({ mergeInto: "theirs" }), params("t1"))).status).toBe(404);
    expect((await PATCH(patch({ mergeInto: "gone" }), params("t1"))).status).toBe(404);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("tags are yours only", () => {
  it("someone else's tag, or none: 404 for rename, merge and delete — nothing written", async () => {
    for (const id of ["theirs", "gone"]) {
      expect((await PATCH(patch({ name: "Mine now" }), params(id))).status).toBe(404);
      expect((await PATCH(patch({ mergeInto: "t1" }), params(id))).status).toBe(404);
      expect((await DELETE(patch(null), params(id))).status).toBe(404);
    }
    expect(tagUpdate).not.toHaveBeenCalled();
    expect(tagDelete).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("signed out: 401", async () => {
    auth.mockResolvedValue(null);
    expect((await PATCH(patch({ name: "x" }), params("t1"))).status).toBe(401);
    expect((await DELETE(patch(null), params("t1"))).status).toBe(401);
    expect((await THUMBNAIL(patch(null), params("m1"))).status).toBe(401);
  });
});

describe("DELETE /api/tags/[id]", () => {
  it("deletes your tag (it comes off its maps; the maps stay)", async () => {
    const res = await DELETE(patch(null), params("t2"));
    expect(res.status).toBe(200);
    expect(tagDelete).toHaveBeenCalledWith({ where: { id: "t2" } });
  });
});

describe("tag names are kept in one Unicode form", () => {
  it("creating, tagging a map and renaming all store NFC", () => {
    const nfd = "ဦး".normalize("NFD");
    expect(createTagSchema.parse({ name: ` ${nfd} ` }).name).toBe("ဦး".normalize("NFC"));
    expect(setMindmapTagsSchema.parse({ tagNames: [nfd] }).tagNames).toEqual(["ဦး".normalize("NFC")]);
    expect(updateTagSchema.parse({ name: nfd })).toEqual({ name: "ဦး".normalize("NFC") });
    expect(setMindmapTagsSchema.safeParse({ tagNames: [" "] }).success).toBe(false);
  });
});

describe("GET /api/mindmaps/[id]/thumbnail", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;

  it("your map's picture as an image, kept by the browser for good", async () => {
    mindmapFindUnique.mockResolvedValue({ ownerId: "u1", thumbnail: dataUrl });
    const res = await THUMBNAIL(patch(null), params("m1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Length")).toBe(String(jpeg.length));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(jpeg);
    expect(mindmapFindUnique).toHaveBeenCalledWith({ where: { id: "m1" }, select: { ownerId: true, thumbnail: true } });
  });

  it("an older PNG picture too", async () => {
    mindmapFindUnique.mockResolvedValue({ ownerId: "u1", thumbnail: `data:image/png;base64,${jpeg.toString("base64")}` });
    expect((await THUMBNAIL(patch(null), params("m1"))).headers.get("Content-Type")).toBe("image/png");
  });

  it("someone else's map, no map, no picture, or not a picture: 404", async () => {
    for (const found of [
      { ownerId: "u2", thumbnail: dataUrl },
      null,
      { ownerId: "u1", thumbnail: null },
      { ownerId: "u1", thumbnail: "data:text/html;base64,PHNjcmlwdD4=" },
      { ownerId: "u1", thumbnail: "data:image/svg+xml;base64,PHN2Zz4=" },
      { ownerId: "u1", thumbnail: "https://example.com/x.png" },
      { ownerId: "u1", thumbnail: `x${dataUrl}` },
    ]) {
      mindmapFindUnique.mockResolvedValueOnce(found);
      expect((await THUMBNAIL(patch(null), params("m1"))).status).toBe(404);
    }
  });
});

describe("PATCH /api/tags/[id] — JSON only (2b-18)", () => {
  it("a form-style body is refused and nothing changes", async () => {
    auth.mockResolvedValue({ user: { id: "u1" } });
    tagFindUnique.mockResolvedValue({ id: "t1", name: "Work", ownerId: "u1" });
    const res = await PATCH(patch({ name: "x" }, "text/plain"), params("t1"));
    expect(res.status).toBe(415);
    expect(tagUpdate).not.toHaveBeenCalled();
    expect(tagDelete).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});
