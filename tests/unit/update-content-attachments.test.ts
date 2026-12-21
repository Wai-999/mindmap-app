import { describe, it, expect, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  mindmap: { update: vi.fn() },
  attachment: { findMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/storage", () => ({ storage: { delete: vi.fn(), save: vi.fn(), read: vi.fn() } }));
vi.mock("@/lib/mindmap/versions", () => ({ snapshotMindmapVersion: vi.fn().mockResolvedValue(undefined) }));

import { applyMindmapUpdate } from "@/lib/mindmap/update-content";
import { encodeContent } from "@/lib/mindmap/content-codec";
import { storage } from "@/lib/storage";

describe("applyMindmapUpdate no longer deletes files of removed nodes (2a-3)", () => {
  it("saving without the image node leaves its attachment for undo / version restore", async () => {
    const updatedAt = new Date("2026-12-20T10:00:00.000Z");
    const node = (id: string) => ({ id, type: "mindmapNode" as const, position: { x: 0, y: 0 }, data: { label: id } });
    const current = {
      id: "m1",
      title: "Plan",
      content: encodeContent({ nodes: [node("root"), node("img")], edges: [] }),
      updatedAt,
    };
    prismaMock.mindmap.update.mockResolvedValue({ ...current, updatedAt: new Date() });

    const result = await applyMindmapUpdate(current as never, {
      content: { nodes: [node("root")], edges: [] },
      clientUpdatedAt: updatedAt.toISOString(),
    });

    expect(result.ok).toBe(true);
    expect(prismaMock.attachment.findMany).not.toHaveBeenCalled();
    expect(prismaMock.attachment.delete).not.toHaveBeenCalled();
    expect(prismaMock.attachment.deleteMany).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });
});
