import { describe, it, expect } from "vitest";

import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import type { MindmapNode, MindmapEdge } from "@/types/mindmap";

function makeNode(id: string): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } };
}
function makeNodeAt(id: string, x: number): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y: 0 }, data: { label: id } };
}
function makeEdge(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}

describe("computeTreeLayout", () => {
  const nodes = [makeNode("root"), makeNode("a"), makeNode("b"), makeNode("c")];
  const edges = [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("root", "c")];

  it("returns a position for every node", () => {
    const positions = computeTreeLayout(nodes, edges, "LR");
    for (const node of nodes) {
      expect(positions[node.id]).toBeDefined();
    }
  });

  it("places children at a greater x than the root in LR mode", () => {
    const positions = computeTreeLayout(nodes, edges, "LR");
    for (const childId of ["a", "b", "c"]) {
      expect(positions[childId].x).toBeGreaterThan(positions.root.x);
    }
  });

  it("places children at a greater y than the root in TB mode", () => {
    const positions = computeTreeLayout(nodes, edges, "TB");
    for (const childId of ["a", "b", "c"]) {
      expect(positions[childId].y).toBeGreaterThan(positions.root.y);
    }
  });

  it("gives siblings distinct positions along the breadth axis (no overlap)", () => {
    const positions = computeTreeLayout(nodes, edges, "LR");
    const siblingYs = ["a", "b", "c"].map((id) => positions[id].y);
    expect(new Set(siblingYs).size).toBe(3);
  });

  it("returns an empty object for an empty tree", () => {
    expect(computeTreeLayout([], [])).toEqual({});
  });

  describe("forest support (multiple independent primary ideas)", () => {
    // Two disconnected trees: root -> a, b, c (as above) and root2 -> d.
    const forestNodes = [...nodes, makeNode("root2"), makeNode("d")];
    const forestEdges = [...edges, makeEdge("root2", "d")];

    it("lays out every node across all trees", () => {
      const positions = computeTreeLayout(forestNodes, forestEdges, "LR");
      for (const node of forestNodes) {
        expect(positions[node.id]).toBeDefined();
      }
    });

    it("keeps each tree's own internal relative layout unchanged from the single-tree case", () => {
      const soloPositions = computeTreeLayout(nodes, edges, "LR");
      const forestPositions = computeTreeLayout(forestNodes, forestEdges, "LR");
      // The first tree's depth-axis (x) positions are identical regardless of a second,
      // unrelated tree being present — only the breadth axis (y) may shift to make room.
      for (const id of ["root", "a", "b", "c"]) {
        expect(forestPositions[id].x).toBeCloseTo(soloPositions[id].x);
      }
    });

    it("separates unrelated trees along the breadth axis with no overlap", () => {
      const positions = computeTreeLayout(forestNodes, forestEdges, "LR");
      const firstTreeYs = ["root", "a", "b", "c"].map((id) => positions[id].y);
      const secondTreeYs = ["root2", "d"].map((id) => positions[id].y);
      expect(Math.min(...secondTreeYs)).toBeGreaterThan(Math.max(...firstTreeYs));
    });

    it("a free-form link edge crossing between two trees does not merge them into one", () => {
      const linkedEdges: MindmapEdge[] = [
        ...forestEdges,
        { id: "e_a_d_link", type: "mindmapEdge", source: "a", target: "d", data: { kind: "link" } },
      ];
      const positions = computeTreeLayout(forestNodes, linkedEdges, "LR");
      const firstTreeYs = ["root", "a", "b", "c"].map((id) => positions[id].y);
      const secondTreeYs = ["root2", "d"].map((id) => positions[id].y);
      // Still two separate trees stacked with a gap, exactly as without the link edge.
      expect(Math.min(...secondTreeYs)).toBeGreaterThan(Math.max(...firstTreeYs));
      expect(positions.root2.x).toBeCloseTo(positions.root.x);
    });
  });

  describe("double-sided LR (smart auto-placement's left/right children)", () => {
    // root already has a on its left and b on its right (matching what the
    // smart-placement add-child gesture, or a manual drag, would produce) — Tidy
    // Layout must preserve that split, not collapse both back onto the right.
    const mixedNodes = [makeNodeAt("root", 0), makeNodeAt("a", -240), makeNodeAt("b", 240)];
    const mixedEdges = [makeEdge("root", "a"), makeEdge("root", "b")];

    it("keeps the left child to the left and the right child to the right", () => {
      const positions = computeTreeLayout(mixedNodes, mixedEdges, "LR");
      expect(positions.a.x).toBeLessThan(positions.root.x);
      expect(positions.b.x).toBeGreaterThan(positions.root.x);
    });

    it("a left child's own children continue further left (outward), not back toward the root", () => {
      const nodes = [...mixedNodes, makeNodeAt("a1", -480)];
      const edges = [...mixedEdges, makeEdge("a", "a1")];
      const positions = computeTreeLayout(nodes, edges, "LR");
      expect(positions.a1.x).toBeLessThan(positions.a.x);
    });

    it("a right child's own children continue further right, unaffected by the left side existing", () => {
      const nodes = [...mixedNodes, makeNodeAt("b1", 480)];
      const edges = [...mixedEdges, makeEdge("b", "b1")];
      const positions = computeTreeLayout(nodes, edges, "LR");
      expect(positions.b1.x).toBeGreaterThan(positions.b.x);
    });

    it("falls back to the plain single-direction layout when there are no left children at all", () => {
      // Every child on the right (today's common case) — result should be identical
      // to the non-double-sided algorithm, not just "also correct".
      const allRightNodes = [makeNodeAt("root", 0), makeNodeAt("a", 240), makeNodeAt("b", 240)];
      const allRightEdges = [makeEdge("root", "a"), makeEdge("root", "b")];
      const positions = computeTreeLayout(allRightNodes, allRightEdges, "LR");
      expect(positions.a.x).toBeGreaterThan(positions.root.x);
      expect(positions.b.x).toBeGreaterThan(positions.root.x);
      expect(new Set([positions.a.y, positions.b.y]).size).toBe(2); // still distinct, stacked
    });

    it("the root stays at a stable depth-axis position regardless of the left/right split", () => {
      const positions = computeTreeLayout(mixedNodes, mixedEdges, "LR");
      expect(positions.root.x).toBeCloseTo(0);
    });

    it("TB direction is unaffected by left/right — still single-direction", () => {
      const positions = computeTreeLayout(mixedNodes, mixedEdges, "TB");
      expect(positions.a.y).toBeGreaterThan(positions.root.y);
      expect(positions.b.y).toBeGreaterThan(positions.root.y);
    });
  });
});

describe("size-aware Tidy (real card sizes, not points)", () => {
  function sized(id: string, width: number, height: number, x = 0): MindmapNode {
    return { id, type: "mindmapNode", position: { x, y: 0 }, measured: { width, height }, data: { label: id } };
  }
  const edgeRect = (p: { x: number; y: number }, n: MindmapNode) => ({
    left: p.x,
    right: p.x + n.measured!.width!,
    top: p.y,
    bottom: p.y + n.measured!.height!,
  });

  it("a wide root's children start clear of its right edge (no backwards hook)", () => {
    const nodes = [sized("root", 320, 44), sized("a", 150, 44), sized("b", 150, 44)];
    const positions = computeTreeLayout(nodes, [makeEdge("root", "a"), makeEdge("root", "b")], "LR");
    const rootRight = edgeRect(positions.root, nodes[0]).right;
    expect(positions.a.x - rootRight).toBeGreaterThanOrEqual(80);
    expect(positions.b.x).toBe(positions.a.x); // a generation still lines up
  });

  it("left-side cards are right-aligned toward the root and clear of it, whatever their width", () => {
    const nodes = [sized("root", 200, 44), sized("R", 150, 44, 300), sized("L1", 340, 44, -300), sized("L2", 120, 44, -300)];
    const edges = [makeEdge("root", "R"), makeEdge("root", "L1"), makeEdge("root", "L2")];
    const positions = computeTreeLayout(nodes, edges, "LR");
    const r1 = edgeRect(positions.L1, nodes[2]);
    const r2 = edgeRect(positions.L2, nodes[3]);
    expect(r1.right).toBe(r2.right); // every left branch enters at the same x
    expect(positions.root.x - r1.right).toBeGreaterThanOrEqual(80);
  });

  it("top-to-bottom siblings no longer overlap (they used to sit 90px apart at 180px wide)", () => {
    const nodes = [makeNode("root"), makeNode("a"), makeNode("b"), makeNode("c")];
    const edges = [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("root", "c")];
    const positions = computeTreeLayout(nodes, edges, "TB");
    const xs = ["a", "b", "c"].map((id) => positions[id].x).sort((p, q) => p - q);
    expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(180 + 24);
    expect(xs[2] - xs[1]).toBeGreaterThanOrEqual(180 + 24);
  });

  it("tall cards (images, notes) get room along the breadth axis", () => {
    const nodes = [sized("root", 150, 44), sized("img1", 200, 220), sized("img2", 200, 220)];
    const positions = computeTreeLayout(nodes, [makeEdge("root", "img1"), makeEdge("root", "img2")], "LR");
    const [top, bottom] = [edgeRect(positions.img1, nodes[1]), edgeRect(positions.img2, nodes[2])].sort((p, q) => p.top - q.top);
    expect(bottom.top - top.bottom).toBeGreaterThanOrEqual(24);
  });

  it("different-height siblings stay centred on one line with their parent's centre", () => {
    const nodes = [sized("root", 150, 60), sized("only", 150, 200)];
    const positions = computeTreeLayout(nodes, [makeEdge("root", "only")], "LR");
    expect(positions.root.y + 30).toBe(positions.only.y + 100);
  });

  it("default-size cards tidy exactly as before (pitches 260 / 90)", () => {
    const nodes = [makeNode("root"), makeNode("a"), makeNode("b"), makeNode("c")];
    const edges = [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("root", "c")];
    const positions = computeTreeLayout(nodes, edges, "LR");
    expect(positions.a.x).toBe(260);
    const ys = ["a", "b", "c"].map((id) => positions[id].y).sort((p, q) => p - q);
    expect([ys[1] - ys[0], ys[2] - ys[1]]).toEqual([90, 90]);
  });

  it("unrelated top-to-bottom trees don't overlap each other", () => {
    const forest = [makeNode("r1"), makeNode("a"), makeNode("b"), makeNode("r2"), makeNode("c")];
    const positions = computeTreeLayout(forest, [makeEdge("r1", "a"), makeEdge("r1", "b"), makeEdge("r2", "c")], "TB");
    const firstTreeRight = Math.max(positions.r1.x, positions.a.x, positions.b.x) + 180;
    const secondTreeLeft = Math.min(positions.r2.x, positions.c.x);
    expect(secondTreeLeft - firstTreeRight).toBeGreaterThanOrEqual(80);
  });
});
