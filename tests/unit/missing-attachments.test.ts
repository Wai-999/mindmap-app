import { describe, it, expect } from "vitest";

import { ideasMissingAttachments } from "@/lib/mindmap/missing-attachments";
import type { AttachmentRecord, MindmapNode } from "@/types/mindmap";

const node = (id: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode =>
  ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id, ...data } }) as MindmapNode;
const record = (nodeId: string): AttachmentRecord => ({ id: `att-${nodeId}`, nodeId, name: "ပုံ.png", url: "/x", size: 1, mimeType: "image/png" });

describe("ideasMissingAttachments", () => {
  it("image and file ideas with no record — in map order", () => {
    const nodes = [node("plain"), node("img", { imageOnly: true }), node("file", { fileOnly: true }), node("img2", { imageOnly: true })];
    expect(ideasMissingAttachments(nodes, [record("img2")])).toEqual(["img", "file"]);
  });

  it("an ordinary idea never needs one, even with a record elsewhere", () => {
    expect(ideasMissingAttachments([node("a"), node("b", { note: "ခ" })], [])).toEqual([]);
  });

  it("nothing missing once every image/file idea has its record", () => {
    const nodes = [node("img", { imageOnly: true }), node("file", { fileOnly: true })];
    expect(ideasMissingAttachments(nodes, [record("img"), record("file")])).toEqual([]);
  });
});
