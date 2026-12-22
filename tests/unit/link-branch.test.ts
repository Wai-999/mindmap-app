import { describe, it, expect, beforeEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { linkBranchOptions } from "@/lib/mindmap/structure";
import { getParentId, getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import { displayLabel, shortLabel } from "@/lib/mindmap/node-label";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x = 0, y = 0): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, data: { label } };
}
function edge(source: string, target: string, kind?: "link"): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, ...(kind ? { data: { kind } } : {}) };
}
const s = () => useEditorStore.getState();

// Two separate trees joined by a dashed link, plus a link inside the first tree:
//   r ─ a ─ a1        x ─ x1
//   a1 ┄┄ x   (link)   a1 ┄┄ r (link, back up its own branch)
const NODES = [
  node("r", "စာမေးပွဲ Exams", 0, 0),
  node("a", "Grammar", 260, 0),
  node("a1", "Particles", 520, 0),
  node("x", "ပြန်လှန်လေ့ကျင့် Revision", 0, 300),
  node("x1", "Past papers", 260, 300),
];
const EDGES = [edge("r", "a"), edge("a", "a1"), edge("x", "x1"), edge("a1", "x", "link"), edge("a1", "r", "link")];

describe("which way a link can become a branch", () => {
  it("offers both directions, marks a move, refuses a loop", () => {
    const opts = linkBranchOptions(EDGES, "e_a1_x");
    expect(opts).toEqual([
      { parentId: "a1", childId: "x", move: false, allowed: true }, // x is a main idea
      { parentId: "x", childId: "a1", move: true, allowed: true }, // a1 already hangs from a
    ]);
    // r above a1 in the same branch: r under a1 would loop; a1 under r is a move.
    const back = linkBranchOptions(EDGES, "e_a1_r");
    expect(back.find((o) => o.parentId === "a1")).toMatchObject({ childId: "r", allowed: false });
    expect(back.find((o) => o.parentId === "r")).toMatchObject({ childId: "a1", move: true, allowed: true });
    // A branch line is not a link.
    expect(linkBranchOptions(EDGES, "e_r_a")).toEqual([]);
  });
});

describe("store: link → branch, detach", () => {
  beforeEach(() => {
    useEditorStore.getState().loadMindmap({ id: "m1", title: "Links", nodes: NODES, edges: EDGES, updatedAt: new Date().toISOString() });
  });

  it("joins the two trees: one main idea fewer, the link becomes the branch line, Markdown shows the whole branch", () => {
    expect(getRootNodes(s().nodes, s().edges)).toHaveLength(2);
    expect(s().convertLinkToHierarchy("e_a1_x", "a1")).toBe(true);
    expect(getRootNodes(s().nodes, s().edges).map((n) => n.id)).toEqual(["r"]);
    expect(getParentId(s().edges, "x")).toBe("a1");
    expect(s().edges.some((e) => e.id === "e_a1_x" && !isHierarchyEdge(e))).toBe(false);
    expect(s().nodes.find((n) => n.id === "x")!.position).toEqual({ x: 0, y: 300 }); // stays put
    expect(s().selectedNodeIds).toEqual(["x"]);
    expect(exportToMarkdown({ nodes: s().nodes, edges: s().edges })).toBe(
      [
        "- စာမေးပွဲ Exams", "  - Grammar", "    - Particles", "      - ပြန်လှန်လေ့ကျင့် Revision", "        - Past papers",
        // The other link (Particles — Exams) is still a link, so it is listed after the outline.
        "", "## Relationships", "", "- Particles — စာမေးပွဲ Exams",
      ].join("\n"),
    );
    s().undo();
    expect(getRootNodes(s().nodes, s().edges)).toHaveLength(2);
    expect(s().edges.find((e) => e.id === "e_a1_x")?.data?.kind).toBe("link");
  });

  it("moving an idea that has a parent needs `move`; a loop is refused without an undo step", () => {
    expect(s().convertLinkToHierarchy("e_a1_x", "x")).toBe(false);
    expect(s().convertLinkToHierarchy("e_a1_r", "a1", { move: true })).toBe(false); // loop
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(s().convertLinkToHierarchy("e_a1_x", "x", { move: true })).toBe(true);
    expect(getParentId(s().edges, "a1")).toBe("x");
    expect(s().edges.filter((e) => e.target === "a1" && isHierarchyEdge(e))).toHaveLength(1);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("detach makes the idea and its branch a main idea where they are; one undo reattaches", () => {
    expect(s().detachFromParent("a")).toBe(true);
    expect(getRootNodes(s().nodes, s().edges).map((n) => n.id).sort()).toEqual(["a", "r", "x"]);
    expect(getParentId(s().edges, "a1")).toBe("a");
    expect(s().nodes.find((n) => n.id === "a")!.position).toEqual({ x: 260, y: 0 });
    expect(s().detachFromParent("r")).toBe(false); // already a main idea
    s().undo();
    expect(getParentId(s().edges, "a")).toBe("r");
  });
});

describe("idea names in menus and toasts", () => {
  it("falls back by kind and never splits a character", () => {
    expect(displayLabel({ data: { label: "  two\nlines " } })).toBe("two lines");
    expect(displayLabel({ data: { label: "", imageOnly: true } })).toBe("Image");
    expect(displayLabel({ data: { label: "", fileOnly: true } })).toBe("File");
    expect(displayLabel({ data: { label: "" } })).toBe("Untitled");
    const long = "😀".repeat(30);
    expect([...shortLabel({ data: { label: long } }, 10)]).toHaveLength(10);
    expect(shortLabel({ data: { label: long } }, 10).endsWith("…")).toBe(true);
  });
});
