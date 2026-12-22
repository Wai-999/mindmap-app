import { describe, it, expect, beforeEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import {
  canReparent,
  dragFollowers,
  findDropTarget,
  nextChildSlot,
  promoteChildrenEdges,
  reparentEdges,
} from "@/lib/mindmap/structure";
import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { getParentId, getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, x = 0, y = 0, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return {
    id,
    type: "mindmapNode",
    position: { x, y },
    data: { label: id, ...extra },
    measured: { width: 120, height: 40 },
  };
}
function edge(source: string, target: string, kind?: "link"): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, ...(kind ? { data: { kind } } : {}) };
}
const s = () => useEditorStore.getState();
const pos = (id: string) => s().nodes.find((n) => n.id === id)!.position;

// Every idea has at most one parent and following parents never loops.
function expectForest(nodes: MindmapNode[], edges: MindmapEdge[]) {
  for (const n of nodes) {
    expect(edges.filter((e) => e.target === n.id && isHierarchyEdge(e)).length).toBeLessThanOrEqual(1);
    const seen = new Set<string>();
    let cur: string | null = n.id;
    while (cur) {
      expect(seen.has(cur)).toBe(false);
      seen.add(cur);
      cur = getParentId(edges, cur);
    }
  }
  expect(new Set(edges.map((e) => e.id)).size).toBe(edges.length);
}

//   r ─ a ─ a1 ─ a1x
//     │   └ a2
//     └ b ─ b1
const NODES = [
  node("r", 0, 0),
  node("a", 260, -100),
  node("a1", 520, -140),
  node("a1x", 780, -140),
  node("a2", 520, -50),
  node("b", 260, 100),
  node("b1", 520, 100),
];
const EDGES = [edge("r", "a"), edge("a", "a1"), edge("a1", "a1x"), edge("a", "a2"), edge("r", "b"), edge("b", "b1")];

describe("structure rules", () => {
  it("a dragged idea brings its whole branch, minus what's already being dragged", () => {
    expect(dragFollowers(EDGES, ["a"]).sort()).toEqual(["a1", "a1x", "a2"]);
    // Overlapping multi-selection: a and a1 both dragged → a1 isn't moved twice.
    expect(dragFollowers(EDGES, ["a", "a1"]).sort()).toEqual(["a1x", "a2"]);
    expect(dragFollowers(EDGES, ["b1"])).toEqual([]);
  });

  it("refuses loops and no-op moves", () => {
    expect(canReparent(EDGES, "a", "a")).toBe(false); // itself
    expect(canReparent(EDGES, "a", "a1x")).toBe(false); // its own grandchild
    expect(canReparent(EDGES, "a1", "a")).toBe(false); // already its parent
    expect(canReparent(EDGES, "r", null)).toBe(false); // already a primary idea
    expect(canReparent(EDGES, "a1", "b")).toBe(true);
    expect(canReparent(EDGES, "a", null)).toBe(true);
  });

  it("re-parenting keeps one parent per idea and replaces a link between the pair", () => {
    const withLink = [...EDGES, edge("b1", "a1", "link")];
    const next = reparentEdges(withLink, "a1", "b1");
    expect(getParentId(next, "a1")).toBe("b1");
    expect(next.some((e) => !isHierarchyEdge(e))).toBe(false);
    expectForest(NODES, next);
    // To a primary idea: the parent line just goes.
    const detached = reparentEdges(EDGES, "b", null);
    expect(getParentId(detached, "b")).toBeNull();
    expect(getRootNodes(NODES, detached).map((n) => n.id).sort()).toEqual(["b", "r"]);
  });

  it("drops onto the idea under the dragged centre, never itself, its branch, its parent or a hidden idea", () => {
    const centreOver = (id: string) => {
      const n = NODES.find((m) => m.id === id)!;
      return { x: n.position.x + 60, y: n.position.y + 20 };
    };
    expect(findDropTarget(NODES, EDGES, "a2", centreOver("b1"), new Set())).toBe("b1");
    expect(findDropTarget(NODES, EDGES, "a", centreOver("a1x"), new Set())).toBeNull(); // own descendant
    expect(findDropTarget(NODES, EDGES, "a1", centreOver("a"), new Set())).toBeNull(); // current parent
    expect(findDropTarget(NODES, EDGES, "a2", centreOver("b1"), new Set(["b1"]))).toBeNull(); // hidden
    expect(findDropTarget(NODES, EDGES, "a2", { x: 2000, y: 2000 }, new Set())).toBeNull();
  });

  it("the next child slot sits past the siblings' whole branches, or beside a childless parent", () => {
    // a's children are on its right; a1 has a child, so the slot is below a2 (the lowest).
    const slot = nextChildSlot(NODES, EDGES, "a", "b1", "right", "side");
    expect(slot.x).toBe(520);
    expect(slot.y).toBe(-50 + 40 + 46);
    // A childless idea: one generation gap to its right, centred on it.
    const first = nextChildSlot(NODES, EDGES, "a2", "b1", "right", "side");
    expect(first).toEqual({ x: 520 + 120 + 80, y: -50 });
    // Left side mirrors.
    const left = nextChildSlot(NODES, EDGES, "a2", "b1", "left", "side");
    expect(left.x).toBe(520 - 80 - 120);
    // Top-to-bottom: to the right of the siblings, at their top.
    const tb = nextChildSlot(NODES, EDGES, "r", "a1x", "right", "down");
    expect(tb.x).toBe(780 + 120 + 46);
  });

  it("deleting just an idea moves its children up and drops links that touched it", () => {
    const withLinks = [...EDGES, edge("a1", "b1", "link"), edge("r", "a1", "link")];
    const next = promoteChildrenEdges(withLinks, "a");
    expect(getParentId(next, "a1")).toBe("r");
    expect(getParentId(next, "a2")).toBe("r");
    expect(next.some((e) => e.source === "a" || e.target === "a")).toBe(false);
    // The r→a1 link is replaced by the new branch line (same pair, same id otherwise).
    expect(next.filter((e) => e.source === "r" && e.target === "a1")).toHaveLength(1);
    expect(next.some((e) => e.source === "a1" && e.target === "b1")).toBe(true);
    expectForest(NODES.filter((n) => n.id !== "a"), next);
    // A primary idea's children become primary ideas.
    const roots = promoteChildrenEdges(EDGES, "r");
    expect(getParentId(roots, "a")).toBeNull();
    expect(getParentId(roots, "b")).toBeNull();
  });
});

describe("store: dragging, dropping, deleting just one idea", () => {
  beforeEach(() => {
    useEditorStore.getState().loadMindmap({
      id: "m1",
      title: "ဖွဲ့စည်းပုံ",
      nodes: NODES,
      edges: EDGES,
      updatedAt: new Date().toISOString(),
    });
  });

  it("followers move by the drag's delta, all inside the drag's one undo step", () => {
    s().commitBeforeDrag();
    const start = { a1: { x: 520, y: -140 }, a1x: { x: 780, y: -140 }, a2: { x: 520, y: -50 } };
    s().moveNodesBy(start, { x: 10, y: 5 });
    s().moveNodesBy(start, { x: 40, y: 30 }); // later frames replace, never accumulate
    expect(pos("a1x")).toEqual({ x: 820, y: -110 });
    expect(pos("b1")).toEqual({ x: 520, y: 100 });
    expect(useHistoryStore.getState().past).toHaveLength(1);
    s().undo();
    expect(pos("a1x")).toEqual({ x: 780, y: -140 });
  });

  it("re-parenting moves the branch into the new parent's next slot; one undo puts it all back", () => {
    expect(s().reparentNode("a1", "b")).toBe(true);
    expect(getParentId(s().edges, "a1")).toBe("b");
    // b's only child b1 is at y 100 → a1 goes below it, a1x keeps its offset.
    expect(pos("a1")).toEqual({ x: 520, y: 100 + 40 + 46 });
    expect(pos("a1x")).toEqual({ x: 780, y: 100 + 40 + 46 });
    expect(s().selectedNodeIds).toEqual(["a1"]);
    expectForest(s().nodes, s().edges);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    s().undo();
    expect(getParentId(s().edges, "a1")).toBe("a");
    expect(pos("a1")).toEqual({ x: 520, y: -140 });
  });

  it("refuses a loop without touching history", () => {
    expect(s().reparentNode("a", "a1x")).toBe(false);
    expect(s().reparentNode("a", "a")).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(s().dirty).toBe(false);
  });

  it("a drop inside a drag adds no second undo step", () => {
    s().commitBeforeDrag();
    expect(s().reparentNode("b1", "a2", { withinDrag: true })).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("Tidy still works after a re-parent: no overlaps, the moved idea sits on its new parent's side", () => {
    s().reparentNode("a1", "b");
    const laid = computeTreeLayout(s().nodes, s().edges, "LR");
    const boxes = s().nodes.map((n) => ({ id: n.id, ...laid[n.id], ...getNodeSize(n) }));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const p = boxes[i], q = boxes[j];
        const overlap = p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
        expect(overlap, `${p.id} × ${q.id}`).toBe(false);
      }
    expect(laid.a1.x).toBeGreaterThan(laid.b.x);
    expect(laid.a1.y).toBeGreaterThan(laid.a.y);
  });

  it("delete-only: children move up, one undo step, and it works on nested picks too", () => {
    s().selectNode("a");
    s().deleteNodesOnly(["a"]);
    expect(s().nodes.some((n) => n.id === "a")).toBe(false);
    expect(getParentId(s().edges, "a1")).toBe("r");
    expect(getParentId(s().edges, "a2")).toBe("r");
    expect(s().selectedNodeIds).toEqual([]);
    s().undo();
    expect(getParentId(s().edges, "a1")).toBe("a");

    // a and its child a1 together: a1x climbs past both to r.
    s().deleteNodesOnly(["a", "a1"]);
    expect(getParentId(s().edges, "a1x")).toBe("r");
    expectForest(s().nodes, s().edges);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });
});
