import { describe, it, expect } from "vitest";
import { Position } from "@xyflow/react";

import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { getBranchEdgeParams, getFloatingEdgeParams, type Rect } from "@/lib/mindmap/floating-edge";
import {
  getBranchSideMap,
  getFanSides,
  getTreeLayoutModes,
  inferMode,
  nodeRect,
  resolveHierarchyEdgeParams,
} from "@/lib/mindmap/edge-docking";
import { mindmapContentSchema } from "@/lib/validations/mindmap";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, width = 150, height = 44, data: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, measured: { width, height }, data: { label: id, ...data } };
}
const edge = (source: string, target: string, kind?: "link"): MindmapEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  ...(kind ? { data: { kind } } : {}),
});

// A wide root with 4 children, each with 2 grandchildren — after Tidy LR the outer
// children sit far enough up/down (dy ±270 vs dx 200) that the old dominant-side rule
// docked them on the root's Top/Bottom: three different exit sides for one fan.
function tidiedTree(direction: "LR" | "TB") {
  const nodes: MindmapNode[] = [node("root", 270, 44)];
  const edges: MindmapEdge[] = [];
  for (let c = 0; c < 4; c++) {
    nodes.push(node(`c${c}`));
    edges.push(edge("root", `c${c}`));
    for (let g = 0; g < 2; g++) {
      nodes.push(node(`c${c}g${g}`));
      edges.push(edge(`c${c}`, `c${c}g${g}`));
    }
  }
  const positions = computeTreeLayout(nodes, edges, direction);
  const placed = nodes.map((n) => ({ ...n, position: positions[n.id] }));
  return { nodes: placed, edges };
}

function rootExits(nodes: MindmapNode[], edges: MindmapEdge[], params: (s: Rect, t: Rect) => ReturnType<typeof getFloatingEdgeParams>) {
  const root = nodeRect(nodes.find((n) => n.id === "root")!);
  return edges
    .filter((e) => e.source === "root")
    .map((e) => params(root, nodeRect(nodes.find((n) => n.id === e.target)!)));
}

describe("branch-side docking", () => {
  it("guard: the old dominant-side rule leaves a tidied fan from more than one side", () => {
    const { nodes, edges } = tidiedTree("LR");
    const sides = new Set(rootExits(nodes, edges, getFloatingEdgeParams).map((p) => p.sourcePosition));
    expect(sides.size).toBeGreaterThan(1);
  });

  it("after Tidy LR every root branch leaves ONE point on the right, Right → Left", () => {
    const { nodes, edges } = tidiedTree("LR");
    const exits = rootExits(nodes, edges, (s, t) => resolveHierarchyEdgeParams(s, t, "LR"));
    expect(new Set(exits.map((p) => `${p.sx},${p.sy}`)).size).toBe(1);
    expect(exits.every((p) => p.sourcePosition === Position.Right && p.targetPosition === Position.Left)).toBe(true);
  });

  it("a two-sided root has exactly two knots", () => {
    const { nodes, edges } = tidiedTree("LR");
    // Mirror two children (and their subtrees) to the left, as alternating add-child does.
    const mirrored = nodes.map((n) => (/^c[01]/.test(n.id) ? { ...n, position: { ...n.position, x: -n.position.x } } : n));
    const exits = rootExits(mirrored, edges, (s, t) => resolveHierarchyEdgeParams(s, t, "LR"));
    expect(new Set(exits.map((p) => `${p.sx},${p.sy}`)).size).toBe(2);
    expect(getFanSides(mirrored, edges, "root")).toEqual(new Set([Position.Left, Position.Right]));
  });

  it("after Tidy TB the fan leaves one Bottom knot", () => {
    const { nodes, edges } = tidiedTree("TB");
    const exits = rootExits(nodes, edges, (s, t) => resolveHierarchyEdgeParams(s, t, "TB"));
    expect(new Set(exits.map((p) => `${p.sx},${p.sy}`)).size).toBe(1);
    expect(exits.every((p) => p.sourcePosition === Position.Bottom)).toBe(true);
  });

  it("radial keeps today's behaviour", () => {
    const s: Rect = { x: 0, y: 0, width: 100, height: 40 };
    const t: Rect = { x: 30, y: 400, width: 100, height: 40 };
    expect(resolveHierarchyEdgeParams(s, t, "radial")).toEqual(getFloatingEdgeParams(s, t));
  });

  it("a child stacked inside the parent's column falls back instead of looping", () => {
    const parent: Rect = { x: 0, y: 0, width: 200, height: 40 };
    const below: Rect = { x: 40, y: 200, width: 150, height: 40 };
    expect(getBranchEdgeParams(parent, below, "horizontal")).toEqual(getFloatingEdgeParams(parent, below));
    const beside: Rect = { x: 400, y: 10, width: 150, height: 40 };
    expect(getBranchEdgeParams(parent, beside, "vertical")).toEqual(getFloatingEdgeParams(parent, beside));
  });

  it("shares one exit point whether the sibling is far up, level or far down", () => {
    const parent: Rect = { x: 0, y: 0, width: 150, height: 44 };
    const points = [-450, 0, 450].map((dy) =>
      getBranchEdgeParams(parent, { x: 260, y: dy, width: 150, height: 44 }, "horizontal"),
    );
    expect(new Set(points.map((p) => `${p.sx},${p.sy},${p.sourcePosition}`)).size).toBe(1);
  });
});

describe("tree layout modes", () => {
  const root: Rect = { x: 0, y: 0, width: 150, height: 44 };

  it("infers TB only for a fan that sits below (or above) and straddles the root", () => {
    expect(inferMode(root, [{ x: -100, y: 260, width: 150, height: 44 }, { x: 100, y: 260, width: 150, height: 44 }])).toBe("TB");
    expect(inferMode(root, [{ x: 0, y: -300, width: 150, height: 44 }])).toBe("TB");
    // Side branch whose remaining children all sit lower-right: still left-right.
    expect(inferMode(root, [{ x: 260, y: 90, width: 150, height: 44 }, { x: 260, y: 180, width: 150, height: 44 }])).toBe("LR");
    expect(inferMode(root, [{ x: 260, y: -45, width: 150, height: 44 }, { x: 260, y: 45, width: 150, height: 44 }])).toBe("LR");
    expect(inferMode(root, [])).toBe("LR");
  });

  it("a stamped layout wins over inference, and every node in the tree inherits it", () => {
    const { nodes, edges } = tidiedTree("TB");
    const stamped = nodes.map((n) => (n.id === "root" ? { ...n, data: { ...n.data, layout: "radial" as const } } : n));
    const modes = getTreeLayoutModes(stamped, edges);
    expect(modes.get("root")).toBe("radial");
    expect(modes.get("c3g1")).toBe("radial");
    expect(getTreeLayoutModes(nodes, edges).get("c0")).toBe("TB");
  });

  it("is memoised on the nodes/edges arrays and ignores link edges", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("a", "b", "link")];
    const first = getTreeLayoutModes(nodes, edges);
    expect(getTreeLayoutModes(nodes, edges)).toBe(first);
    expect(first.get("a")).toBe("LR");
    expect(first.get("b")).toBe("LR"); // a link doesn't make b a child: it's its own root
  });

  it("survives a cycle in corrupt content", () => {
    expect(() => getTreeLayoutModes([node("a"), node("b")], [edge("a", "b"), edge("b", "a")])).not.toThrow();
  });
});

describe("Tidy stamps the layout on the roots it moved (one undo step)", () => {
  it("applyLayout(positions, mode) sets data.layout on affected roots only", () => {
    useEditorStore.getState().loadMindmap({
      id: "m",
      title: "t",
      nodes: [node("r1"), node("k1"), node("r2")],
      edges: [edge("r1", "k1")],
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
    useEditorStore.getState().applyLayout({ r1: { x: 0, y: 0 }, k1: { x: 260, y: 0 } }, "TB");
    const byId = Object.fromEntries(useEditorStore.getState().nodes.map((n) => [n.id, n]));
    expect(byId.r1.data.layout).toBe("TB");
    expect(byId.k1.data.layout).toBeUndefined();
    expect(byId.r2.data.layout).toBeUndefined();

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().nodes.find((n) => n.id === "r1")!.data.layout).toBeUndefined();
  });

  it("the content schema accepts the new optional field and still accepts old content", () => {
    const content = { nodes: [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "a", layout: "LR" } }], edges: [] };
    expect(mindmapContentSchema.safeParse(content).success).toBe(true);
    const old = { nodes: [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "a" } }], edges: [] };
    expect(mindmapContentSchema.safeParse(old).success).toBe(true);
  });
});

// 2b-1: the sides a link's arrowhead keeps off.
describe("getBranchSideMap", () => {
  it("lists where each idea's branches leave and where its parent's branch arrives; links don't count", () => {
    const at = (n: MindmapNode, x: number, y: number) => ({ ...n, position: { x, y } });
    const nodes = [at(node("root"), 0, 0), at(node("a"), 300, 0), at(node("a1"), 600, 0), at(node("lone"), 0, 300)];
    const edges = [edge("root", "a"), edge("a", "a1"), edge("a1", "lone", "link")];
    const map = getBranchSideMap(nodes, edges);
    expect([...map.get("root")!]).toEqual([Position.Right]);
    expect([...map.get("a")!].sort()).toEqual([Position.Left, Position.Right].sort());
    expect([...map.get("a1")!]).toEqual([Position.Left]);
    expect(map.has("lone")).toBe(false);
    expect(getBranchSideMap(nodes, edges)).toBe(map); // cached per nodes/edges arrays
  });
});
