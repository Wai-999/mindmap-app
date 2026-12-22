import { describe, it, expect } from "vitest";

import { bringToFront, isLocked, keepLockedInPlace, planRemoval, sendToBack } from "@/lib/mindmap/layers";
import { mindmapContentSchema, storedContentSchema } from "@/lib/validations/mindmap";
import { buildClipboard } from "@/lib/mindmap/clipboard";
import { withSelectionAndDim } from "@/lib/mindmap/dim";
import { changedNodeIds } from "@/lib/mindmap/history-diff";
import { exportToJson } from "@/lib/export/to-json";
import { parseJsonImport } from "@/lib/export/from-json";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// 3-1 (C13-slim): lock and layers, the rules on their own.
const node = (id: string, extra: Partial<MindmapNode> = {}, data: Partial<MindmapNode["data"]> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  ...extra,
  data: { label: id, ...data },
});
const locked = (id: string, extra: Partial<MindmapNode> = {}) => node(id, extra, { locked: true });
const branch = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const z = (nodes: MindmapNode[]) => Object.fromEntries(nodes.map((n) => [n.id, n.zIndex ?? 0]));

describe("keepLockedInPlace", () => {
  it("a locked idea goes back to where it was, at its size; others move as asked", () => {
    const before = [locked("a", { position: { x: 1, y: 2 }, width: 100, height: 40 }), node("b")];
    const after = before.map((n) => ({ ...n, position: { x: 50, y: 60 }, width: 300 }));
    const kept = keepLockedInPlace(before, after);
    expect(kept[0]).toMatchObject({ position: { x: 1, y: 2 }, width: 100, height: 40 });
    expect(kept[1]).toMatchObject({ position: { x: 50, y: 60 }, width: 300 });
  });

  it("a size it never had is taken away again (content-sized stays content-sized)", () => {
    const before = [locked("a")];
    const kept = keepLockedInPlace(before, [{ ...before[0], width: 300, height: 90 }]);
    expect("width" in kept[0]).toBe(false);
    expect("height" in kept[0]).toBe(false);
  });

  it("everything else about it changes as asked (label, style, the lock itself)", () => {
    const before = [locked("a", { position: { x: 1, y: 2 } })];
    const after = [{ ...before[0], data: { label: "renamed", color: "#f00" } }];
    expect(keepLockedInPlace(before, after)[0].data).toEqual({ label: "renamed", color: "#f00" });
  });

  it("nothing locked, or nothing moved: the very same array", () => {
    const plain = [node("a"), node("b")];
    const moved = plain.map((n) => ({ ...n, position: { x: 9, y: 9 } }));
    expect(keepLockedInPlace(plain, moved)).toBe(moved);
    const withLock = [locked("a"), node("b")];
    const relabelled = [withLock[0], { ...withLock[1], data: { label: "x" } }];
    expect(keepLockedInPlace(withLock, relabelled)).toBe(relabelled);
  });

  it("an idea that wasn't locked before (just unlocked, or new) isn't held", () => {
    const before = [node("a")];
    const after = [{ ...locked("a"), position: { x: 5, y: 5 } }];
    expect(keepLockedInPlace(before, after)).toBe(after);
  });
});

describe("Bring to front / Send to back", () => {
  const map = [node("a"), node("b", { zIndex: 3 }), node("c", { zIndex: -2 }), node("d")];

  it("front: above every other idea", () => {
    expect(bringToFront(map, ["a"])).toEqual({ a: 4 });
  });

  it("back: below every other idea", () => {
    expect(sendToBack(map, ["a"])).toEqual({ a: -3 });
  });

  it("several: above (or below) all others, keeping their own order — by layer, then map order", () => {
    expect(bringToFront(map, ["d", "c", "a"])).toEqual({ c: 4, a: 5, d: 6 });
    expect(sendToBack(map, ["b", "a", "d"])).toEqual({ a: -5, d: -4, b: -3 });
  });

  it("already there: null (nothing to change, nothing to undo)", () => {
    expect(bringToFront(map, ["b"])).toBeNull();
    expect(sendToBack(map, ["c"])).toBeNull();
    // On the same layer, map order decides (later is drawn on top).
    const tied = [node("a", { zIndex: 1 }), node("b", { zIndex: 1 })];
    expect(bringToFront(tied, ["b"])).toBeNull();
    expect(bringToFront(tied, ["a"])).toEqual({ a: 2 });
    expect(sendToBack(tied, ["a"])).toBeNull();
    expect(sendToBack(tied, ["b"])).toEqual({ b: 0 });
  });

  it("nothing else on the map, or no such idea: null", () => {
    expect(bringToFront([node("a")], ["a"])).toBeNull();
    expect(sendToBack(map, ["gone"])).toBeNull();
    expect(bringToFront(map, [])).toBeNull();
  });
});

describe("planRemoval", () => {
  // r ─ p(locked) ─ c ;  r ─ q
  const nodes = [node("r"), locked("p"), node("c"), node("q"), node("free")];
  const edges = [branch("r", "p"), branch("p", "c"), branch("r", "q")];

  it("a branch goes, except a locked idea inside it", () => {
    const plan = planRemoval(nodes, edges, ["r"], true);
    expect([...plan.remove].sort()).toEqual(["c", "q", "r"]);
    expect(plan).toMatchObject({ removed: ["r"], kept: 1 });
  });

  it("a locked idea chosen stays — with its whole branch", () => {
    const plan = planRemoval(nodes, edges, ["p"], true);
    expect(plan.remove.size).toBe(0);
    expect(plan).toMatchObject({ removed: [], kept: 1 });
  });

  it("several: the others go; each locked idea is counted once", () => {
    const plan = planRemoval(nodes, edges, ["r", "p", "free"], true);
    expect([...plan.remove].sort()).toEqual(["c", "free", "q", "r"]);
    expect(plan).toMatchObject({ removed: ["r", "free"], kept: 1 });
  });

  it("keep its ideas (no branches): only the chosen, unlocked ones", () => {
    const plan = planRemoval(nodes, edges, ["r", "p"], false);
    expect([...plan.remove]).toEqual(["r"]);
    expect(plan).toMatchObject({ removed: ["r"], kept: 1 });
  });

  it("nothing locked: exactly as before", () => {
    const plain = nodes.map((n) => node(n.id));
    expect([...planRemoval(plain, edges, ["r"], true).remove].sort()).toEqual(["c", "p", "q", "r"]);
    expect(planRemoval(plain, edges, ["gone"], true)).toMatchObject({ removed: [], kept: 0 });
  });
});

describe("saved with the map", () => {
  it("the lock and the layer survive the server's schema", () => {
    const content = { nodes: [{ ...locked("a"), zIndex: -4 }, node("b")], edges: [] };
    const parsed = storedContentSchema.parse(content);
    expect(parsed.nodes[0]).toMatchObject({ zIndex: -4, data: { locked: true } });
    expect(mindmapContentSchema.parse(content).nodes[0].zIndex).toBe(-4);
  });

  it("a JSON export, imported again, keeps the locks and layers", () => {
    const content = { nodes: [{ ...locked("a"), zIndex: -4 }, node("b", { zIndex: 2 })], edges: [] };
    const back = parseJsonImport(exportToJson("ခရီးစဉ် Trip", content)).content;
    expect(back.nodes.map((n) => [n.id, n.zIndex, n.data.locked])).toEqual([
      ["a", -4, true],
      ["b", 2, undefined],
    ]);
    // Only true or false is a lock.
    expect(() => parseJsonImport(JSON.stringify({ nodes: [node("a", {}, { locked: "yes" as unknown as boolean })], edges: [] }))).toThrow();
  });

  it("maps from before have neither, and read as before", () => {
    const parsed = storedContentSchema.parse({ nodes: [node("a")], edges: [] });
    expect(parsed.nodes[0].zIndex).toBeUndefined();
    expect(isLocked(parsed.nodes[0])).toBe(false);
  });

  it("a layer is a whole number within bounds", () => {
    for (const zIndex of [1.5, 2_000_000, -2_000_000]) {
      expect(storedContentSchema.safeParse({ nodes: [node("a", { zIndex })], edges: [] }).success).toBe(false);
    }
  });
});

describe("copies", () => {
  it("arrive unlocked, on the default layer — they're made to be moved", () => {
    const payload = buildClipboard([{ ...locked("a"), zIndex: 7 }], [], [], ["a"], "m1")!;
    expect(payload.nodes[0].data.locked).toBeUndefined();
    expect(payload.nodes[0].zIndex).toBeUndefined();
  });
});

describe("on the canvas", () => {
  it("the idea being dragged is drawn above every layer, only while dragged", () => {
    const [a, b] = withSelectionAndDim([node("a", { zIndex: -5, dragging: true }), node("b", { zIndex: 999_999 })], new Set(), null, null);
    expect(a.zIndex).toBeGreaterThan(2_000_001); // above the highest layer, selected
    expect(b.zIndex).toBe(1_999_998); // twice its layer
  });

  it("a locked idea can't be dragged; others are handed over untouched", () => {
    const plain = node("b");
    const [a, b] = withSelectionAndDim([locked("a"), plain], new Set(), null, null);
    expect(a.draggable).toBe(false);
    expect(b).toBe(plain);
  });

  it("Undo of a layer change shows that idea", () => {
    const before = { nodes: [node("a"), node("b")], edges: [] };
    const after = { nodes: [node("a"), node("b", { zIndex: 1 })], edges: [] };
    expect([...changedNodeIds(before, after)]).toEqual(["b"]);
  });

  it("stacked by layer; a selected idea above the others on its layer only; sent-back stays under the lines", () => {
    const nodes = [node("a", { zIndex: 2 }), node("b"), node("c"), node("d", { zIndex: -1 }), node("e", { zIndex: 1 })];
    // b selected: above c (same layer), below a and e (brought forward).
    expect(z(withSelectionAndDim(nodes, new Set(["b", "d"]), null, null))).toEqual({ a: 4, b: 1, c: 0, d: -1, e: 2 });
    // Nothing selected: the layers' order, ties left to map order.
    expect(z(withSelectionAndDim(nodes, new Set(), null, null))).toEqual({ a: 4, b: 0, c: 0, d: -2, e: 2 });
  });

  it("no layer, not selected: handed over untouched (React Flow skips it)", () => {
    const plain = node("b");
    expect(withSelectionAndDim([plain], new Set(), null, null)[0]).toBe(plain);
  });
});
