import { describe, it, expect } from "vitest";

import { computeSubtreeLayout, computeTreeLayout, balancedLeftIds } from "@/lib/mindmap/layout-tree";
import { computeRadialLayout } from "@/lib/mindmap/layout-radial";
import { getLayoutRoots } from "@/lib/mindmap/layout-forest";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { importFromMarkdown } from "@/lib/export/from-markdown";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

type Data = Partial<MindmapNode["data"]>;
function card(id: string, w: number, h: number, x = 0, y = 0, data: Data = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, measured: { width: w, height: h }, data: { label: id, ...data } };
}
function edge(source: string, target: string, kind?: "link"): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, ...(kind ? { data: { kind } } : {}) };
}

// A real-looking map: Burmese labels wrap to two lines (64px tall, up to 280 wide),
// mixed with short English cards, an image and a sticky note in the tree.
function burmeseMap(): { nodes: MindmapNode[]; edges: MindmapEdge[] } {
  const nodes = [card("root", 240, 64, 0, 0, { label: "မြန်မာစာ စာမေးပွဲ ပြင်ဆင်ခြင်း" })];
  const edges: MindmapEdge[] = [];
  let n = 0;
  const add = (parent: string, depth: number, x: number, y: number) => {
    const count = depth === 1 ? 5 : depth === 2 ? 3 : 0;
    for (let i = 0; i < count; i++) {
      const id = `n${n++}`;
      const wide = (n * 7) % 3 === 0;
      const data: Data = n % 11 === 0 ? { imageOnly: true } : { label: wide ? "ကဗျာ နှင့် စကားပြေ ဖတ်စာများ" : "Notes" };
      nodes.push(card(id, n % 11 === 0 ? 240 : wide ? 280 : 120, n % 11 === 0 ? 180 : wide ? 64 : 44, x, y + i * 10, data));
      edges.push(edge(parent, id));
      add(id, depth + 1, x + 10, y + i * 10);
    }
  };
  add("root", 1, 300, -100);
  // Two root children on the left.
  nodes[1].position = { x: -400, y: -50 };
  nodes[5].position = { x: -400, y: 50 };
  return { nodes, edges };
}

function overlapsAny(nodes: MindmapNode[], positions: Record<string, { x: number; y: number }>) {
  const boxes = nodes
    .filter((n) => positions[n.id])
    .map((n) => ({ id: n.id, ...positions[n.id], ...getNodeSize(n) }));
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) hits.push(`${a.id}×${b.id}`);
    }
  }
  return hits;
}

const placed = (nodes: MindmapNode[], p: Record<string, { x: number; y: number }>) =>
  nodes.map((n) => (p[n.id] ? { ...n, position: p[n.id] } : n));

describe("size-aware Tidy", () => {
  it.each([
    ["LR", (n: MindmapNode[], e: MindmapEdge[]) => computeTreeLayout(n, e, "LR")],
    ["TB", (n: MindmapNode[], e: MindmapEdge[]) => computeTreeLayout(n, e, "TB")],
    ["balanced", (n: MindmapNode[], e: MindmapEdge[]) => computeTreeLayout(n, e, "LR", { balanced: true })],
    ["radial", computeRadialLayout],
  ] as const)("%s: no two cards overlap with long two-line Burmese labels", (_name, layout) => {
    const { nodes, edges } = burmeseMap();
    const p = layout(nodes, edges);
    expect(nodes.every((n) => p[n.id])).toBe(true);
    expect(overlapsAny(nodes, p)).toEqual([]);
  });

  it("is stable: tidying again changes nothing (LR, TB, radial, two trees)", () => {
    const { nodes, edges } = burmeseMap();
    const second = [card("r2", 150, 44, 50, 30), card("r2a", 150, 44, 50, 30)];
    const all = [...nodes, ...second];
    const allEdges = [...edges, edge("r2", "r2a")];
    for (const layout of [
      (n: MindmapNode[]) => computeTreeLayout(n, allEdges, "LR"),
      (n: MindmapNode[]) => computeTreeLayout(n, allEdges, "TB"),
      (n: MindmapNode[]) => computeRadialLayout(n, allEdges),
    ]) {
      const once = placed(all, layout(all));
      const twice = layout(once);
      for (const n of once) expect(twice[n.id] ?? n.position).toEqual(n.position);
      expect(overlapsAny(once, Object.fromEntries(once.map((n) => [n.id, n.position])))).toEqual([]);
    }
  });

  it("each tree stays where its root is; only an overlapping tree moves", () => {
    const nodes = [card("r1", 150, 44, 1000, 500), card("a", 150, 44), card("r2", 150, 44, -2000, 3000), card("b", 150, 44)];
    const edges = [edge("r1", "a"), edge("r2", "b")];
    const p = computeTreeLayout(nodes, edges, "LR");
    expect(p.r1).toEqual({ x: 1000, y: 500 });
    expect(p.r2).toEqual({ x: -2000, y: 3000 });
  });

  it("free sticky notes, text, images and files don't move; linked ones follow their idea", () => {
    const nodes = [
      card("root", 150, 44, 0, 0),
      card("a", 150, 44, 0, 0),
      card("note", 180, 180, 900, -600, { sticky: true }),
      card("txt", 120, 32, -700, 400, { textOnly: true }),
      card("pic", 240, 180, 2000, 2000, { imageOnly: true }),
      card("side", 180, 180, 220, 120, { sticky: true }), // linked to "a", 220/120 from it
    ];
    const edges = [edge("root", "a"), edge("a", "side", "link")];
    expect(getLayoutRoots(nodes, edges).map((n) => n.id)).toEqual(["root"]);
    const p = computeTreeLayout(nodes, edges, "LR");
    expect(p.note).toBeUndefined();
    expect(p.txt).toBeUndefined();
    expect(p.pic).toBeUndefined();
    expect(p.side).toEqual({ x: p.a.x + 220, y: p.a.y + 120 });
  });

  it("a linked note that would land on an idea slides clear of it", () => {
    const nodes = [card("root", 150, 44), card("a", 150, 44, 0, 0), card("b", 150, 44, 0, 10), card("side", 100, 40, 0, 0, { sticky: true })];
    const edges = [edge("root", "a"), edge("root", "b"), edge("a", "side", "link")];
    const p = computeTreeLayout(nodes, edges, "LR");
    expect(overlapsAny(nodes, p)).toEqual([]);
  });

  it("radial: a linked note leans away from the cluster's centre, never into it", () => {
    // "side" sat to the right of "a"; radial puts "a" left of the root (first child at
    // the top, the second goes round), so the note must end up further out, not inward.
    const nodes = [card("root", 150, 44, 0, 0), card("a", 150, 44, 300, 0), card("b", 150, 44, 300, 90), card("side", 120, 60, 500, 0, { sticky: true })];
    const edges = [edge("root", "a"), edge("root", "b"), edge("b", "side", "link")];
    const p = computeRadialLayout(nodes, edges);
    const out = (id: string) => Math.hypot(p[id].x - p.root.x, p[id].y - p.root.y);
    expect(out("side")).toBeGreaterThan(out("b"));
    expect(overlapsAny(nodes, p)).toEqual([]);
  });

  it("balanced: both sides carry about the same number of end ideas, order kept per side", () => {
    // Leaf counts: A 4, B 1, C 2, D 1 → A right; then B, C, D fill the left (4 = 4).
    const nodes = ["root", "A", "B", "C", "D", "a1", "a2", "a3", "a4", "c1", "c2"].map((id, i) => card(id, 150, 44, 0, i));
    const edges = [
      ...["A", "B", "C", "D"].map((c) => edge("root", c)),
      ...["a1", "a2", "a3", "a4"].map((c) => edge("A", c)),
      edge("C", "c1"),
      edge("C", "c2"),
    ];
    expect([...balancedLeftIds("root", edges)].sort()).toEqual(["B", "C", "D"]);
    const p = computeTreeLayout(nodes, edges, "LR", { balanced: true });
    expect(p.A.x).toBeGreaterThan(p.root.x);
    for (const id of ["B", "C", "D"]) expect(p[id].x).toBeLessThan(p.root.x);
    expect(p.B.y).toBeLessThan(p.C.y);
    expect(p.C.y).toBeLessThan(p.D.y);
    // A normal Tidy afterwards keeps the sides it now has.
    const again = computeTreeLayout(placed(nodes, p), edges, "LR");
    for (const id of ["B", "C", "D"]) expect(again[id].x).toBeLessThan(again.root.x);
  });

  it("Tidy selected branch re-lays only that branch and slides its neighbours clear", () => {
    // root → A (with 4 children squashed on top of each other), B just below A.
    const nodes = [
      card("root", 150, 44, 0, 0),
      card("A", 150, 44, 260, 0),
      ...[0, 1, 2, 3].map((i) => card(`a${i}`, 150, 44, 520, 0)),
      card("B", 150, 44, 260, 90),
      card("b0", 150, 44, 520, 90),
      card("other", 150, 44, 3000, 3000),
    ];
    const edges = [edge("root", "A"), edge("root", "B"), edge("B", "b0"), ...[0, 1, 2, 3].map((i) => edge("A", `a${i}`))];
    const p = computeSubtreeLayout(nodes, edges, "A", computeRadialLayout);
    expect(p.A).toEqual({ x: 260, y: 0 }); // the branch's own idea stays put
    expect(p.root).toBeUndefined(); // so does everything outside it…
    expect(p.other).toBeUndefined();
    expect(p.B.y - 90).toBe(p.b0.y - 90); // …except B's branch, which moved as one
    expect(p.B.y).toBeGreaterThan(90);
    expect(overlapsAny(nodes, { ...Object.fromEntries(nodes.map((n) => [n.id, n.position])), ...p })).toEqual([]);
  });

  it("a left branch grows left when tidied on its own", () => {
    const nodes = [card("root", 150, 44, 0, 0), card("L", 150, 44, -300, 0), card("l1", 150, 44, -300, 0), card("l2", 150, 44, -300, 0)];
    const edges = [edge("root", "L"), edge("L", "l1"), edge("L", "l2")];
    const p = computeSubtreeLayout(nodes, edges, "L", computeRadialLayout);
    expect(p.l1.x + 150).toBeLessThan(p.L.x);
    expect(p.l2.x).toBe(p.l1.x);
  });

  it("unmeasured nodes use their kind's size (images, notes, files, text)", () => {
    const bare = (data: Data): MindmapNode => ({ id: "x", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "", ...data } });
    expect(getNodeSize(bare({ imageOnly: true }))).toEqual({ width: 240, height: 180 });
    expect(getNodeSize(bare({ imageOnly: true, size: "large" }))).toEqual({ width: 360, height: 270 });
    expect(getNodeSize(bare({ sticky: true }))).toEqual({ width: 180, height: 180 });
    expect(getNodeSize(bare({ fileOnly: true })).height).toBe(52);
    expect(getNodeSize(bare({ textOnly: true })).height).toBe(32);
    expect(getNodeSize(bare({ shape: "parallelogram" }))).toEqual({ width: 170, height: 94 });
    expect(getNodeSize(bare({}))).toEqual({ width: 180, height: 44 });
  });

  it("Markdown import still lays out a tree", () => {
    const { nodes } = importFromMarkdown("- ကျောင်းစာ\n  - Maths\n    - Algebra\n  - Burmese\n- Second idea\n");
    const at = (label: string) => nodes.find((n) => n.data.label === label)!.position;
    expect(at("Maths").x).toBeGreaterThan(at("ကျောင်းစာ").x);
    expect(at("Algebra").x).toBeGreaterThan(at("Maths").x);
    expect(at("Burmese").y).toBeGreaterThan(at("Maths").y);
    expect(overlapsAny(nodes, Object.fromEntries(nodes.map((n) => [n.id, n.position])))).toEqual([]);
  });
});
