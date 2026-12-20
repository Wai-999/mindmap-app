import { describe, it, expect } from "vitest";

import { canonicalContent, sameContent, stableStringify } from "@/lib/mindmap/canonical-content";
import { getDepth, getDescendantIds } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge } from "@/types/mindmap";

const node = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "mindmapNode",
  position: { x: 1, y: 2 },
  data: { label },
  ...extra,
});

describe("canonical content", () => {
  it("ignores key order", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it("treats the client copy (with React Flow runtime fields) and the server copy as the same", () => {
    const client = { nodes: [node("a", "Idea", { selected: true, dragging: false, measured: { width: 9 } })], edges: [] };
    const server = { edges: [], nodes: [{ data: { label: "Idea" }, position: { y: 2, x: 1 }, type: "mindmapNode", id: "a" }] };
    expect(sameContent(client, server)).toBe(true);
  });

  it("detects a real difference", () => {
    expect(sameContent({ nodes: [node("a", "Idea")], edges: [] }, { nodes: [node("a", "Idea 2")], edges: [] })).toBe(false);
  });

  it("returns null for content that doesn't pass the schema", () => {
    expect(canonicalContent({ nodes: "nope" })).toBeNull();
    expect(sameContent({ nodes: "nope" }, { nodes: "nope" })).toBe(false);
  });
});

describe("tree walks survive a corrupt cycle", () => {
  const edge = (source: string, target: string): MindmapEdge => ({ id: `${source}-${target}`, source, target });
  const cycle = [edge("a", "b"), edge("b", "c"), edge("c", "a")];

  it("getDescendantIds terminates and lists each node once", () => {
    expect(getDescendantIds(cycle, "a").sort()).toEqual(["b", "c"]);
  });

  it("getDepth terminates", () => {
    expect(getDepth(cycle, "a")).toBe(2);
  });
});
