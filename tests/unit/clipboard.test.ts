import { describe, it, expect, beforeEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import {
  boundsOf,
  buildClipboard,
  instantiate,
  parseClipboard,
  pasteParent,
  serializeClipboard,
  type ClipboardPayload,
} from "@/lib/mindmap/clipboard";
import { getChildIds, getParentId, getRootNodes } from "@/lib/mindmap/tree-utils";
import { setLastCanvasPoint, clearLastCanvasPoint } from "@/lib/mindmap/canvas-cursor";
import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x: number, y: number, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, data: { label, ...extra }, measured: { width: 120, height: 40 } };
}
function edge(source: string, target: string, link = false): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, ...(link ? { data: { kind: "link" as const } } : {}) };
}
const s = () => useEditorStore.getState();
const at = (id: string) => s().nodes.find((n) => n.id === id)!.position;

//   r ─ a ─ a1 (a collapsed)
//     ├ b ─ b1
//     └ c            note (sticky, free)   link a1 ⇢ b1, link b ⇢ note
const NODES = [
  node("r", "ပင်မ Root", 0, 0),
  node("a", "Grammar", 260, -100, { collapsed: true }),
  node("a1", "Particles", 520, -100),
  node("b", "Essays", 260, 0),
  node("b1", "Essay 1", 520, 0),
  node("c", "Poems", 260, 100),
  { ...node("note", "Remember", 900, 300, { sticky: true }), selected: true } as MindmapNode,
];
const EDGES = [
  edge("r", "a"),
  edge("a", "a1"),
  edge("r", "b"),
  edge("b", "b1"),
  edge("r", "c"),
  edge("a1", "b1", true),
  edge("b", "note", true),
];
const FILES: AttachmentRecord[] = [
  { id: "f1", nodeId: "a1", name: "p.png", url: "/x/f1", size: 10, mimeType: "image/png" },
  { id: "f2", nodeId: "c", name: "q.pdf", url: "/x/f2", size: 20, mimeType: "application/pdf" },
];

function load(nodes = NODES, edges = EDGES) {
  s().loadMindmap({ id: "m1", title: "Map", nodes, edges, updatedAt: new Date().toISOString() });
  s().setAttachments(FILES);
}

describe("copying", () => {
  it("takes each selected idea with everything under it (folded parts too), the lines between them and their files", () => {
    const p = buildClipboard(NODES, EDGES, FILES, ["a", "b"], "m1")!;
    expect(p.nodes.map((n) => n.id)).toEqual(["a", "a1", "b", "b1"]);
    expect(p.edges.map((e) => e.id)).toEqual(["e_a_a1", "e_b_b1", "e_a1_b1"]); // not r→a, not b⇢note
    expect(p.files.map((f) => f.id)).toEqual(["f1"]);
    expect(p.mapId).toBe("m1");
  });

  it("leaves out what only matters on screen", () => {
    const p = buildClipboard(NODES, EDGES, [], ["note"], "m1")!;
    expect(p.nodes[0]).toEqual({ id: "note", type: "mindmapNode", position: { x: 900, y: 300 }, data: { label: "Remember", sticky: true } });
    expect(buildClipboard(NODES, EDGES, [], [], "m1")).toBeNull();
    expect(buildClipboard(NODES, EDGES, [], ["gone"], "m1")).toBeNull();
  });

  it("puts a plain-text outline next to the app's own copy, and reads its own copy back", () => {
    const p = buildClipboard(NODES, EDGES, FILES, ["r"], "m1")!;
    const { json, text } = serializeClipboard(p);
    expect(text.split("\n").slice(0, 3)).toEqual(["- ပင်မ Root", "  - Grammar", "    - Particles"]);
    expect(parseClipboard(json)).toEqual(p);
  });
});

describe("reading the clipboard", () => {
  const good: ClipboardPayload = { app: "mindmap", v: 1, mapId: null, nodes: [node("x", "X", 0, 0)], edges: [], files: [] };

  it("ignores anything that isn't this app's ideas", () => {
    expect(parseClipboard("hello")).toBeNull();
    expect(parseClipboard(JSON.stringify({ ...good, app: "other" }))).toBeNull();
    expect(parseClipboard(JSON.stringify({ ...good, v: 2 }))).toBeNull();
    expect(parseClipboard(JSON.stringify({ ...good, nodes: [] }))).toBeNull();
    const many = Array.from({ length: 2001 }, (_, i) => node(`n${i}`, "x", 0, 0));
    expect(parseClipboard(JSON.stringify({ ...good, nodes: many }))).toBeNull();
  });

  it("keeps unknown future fields on ideas (like saved maps do)", () => {
    const future = { ...good, nodes: [{ ...good.nodes[0], data: { label: "X", glow: "soft" } }] };
    expect(parseClipboard(JSON.stringify(future))!.nodes[0].data).toEqual({ label: "X", glow: "soft" });
  });

  it("drops lines that would break the tree: missing ends, repeats, second parents, loops", () => {
    const raw = {
      ...good,
      nodes: [node("x", "X", 0, 0), node("y", "Y", 0, 0), node("z", "Z", 0, 0), node("x", "dup", 0, 0)],
      edges: [edge("x", "y"), edge("y", "z"), edge("z", "x"), edge("x", "z"), edge("x", "ghost"), edge("x", "y")],
      files: [{ id: "f", nodeId: "ghost", name: "a", mimeType: "image/png", size: 1 }],
    };
    const p = parseClipboard(JSON.stringify(raw))!;
    expect(p.nodes.map((n) => n.data.label)).toEqual(["X", "Y", "Z"]);
    expect(p.edges.map((e) => e.id)).toEqual(["e_x_y", "e_y_z"]);
    expect(p.files).toEqual([]);
  });
});

describe("new copies", () => {
  it("get new ids everywhere, keep their shape, and a branch line beats a link between the same two", () => {
    const p = buildClipboard(NODES, [...EDGES, edge("a", "a1", true)], [], ["r"], "m1")!;
    const inst = instantiate(p, { x: 10, y: 5 });
    const newIds = new Set(inst.nodes.map((n) => n.id));
    expect([...newIds].some((id) => NODES.some((n) => n.id === id))).toBe(false);
    expect(inst.edges.every((e) => newIds.has(e.source) && newIds.has(e.target))).toBe(true);
    expect(inst.edges.filter((e) => e.source === inst.idMap.get("a") && e.target === inst.idMap.get("a1"))).toHaveLength(1);
    expect(inst.edges.find((e) => e.source === inst.idMap.get("a"))!.data?.kind).toBeUndefined();
    expect(inst.topIds).toEqual([inst.idMap.get("r")]);
    expect(inst.nodes.find((n) => n.id === inst.idMap.get("b"))!.position).toEqual({ x: 270, y: 5 });
  });

  it("go under a single selected idea only when they're all ideas", () => {
    const ideas = buildClipboard(NODES, EDGES, [], ["b"], "m1")!;
    const sticky = buildClipboard(NODES, EDGES, [], ["note"], "m1")!;
    expect(pasteParent(NODES, ["c"], new Set(), ideas)).toBe("c");
    expect(pasteParent(NODES, ["c"], new Set(), sticky)).toBeNull();
    expect(pasteParent(NODES, ["note"], new Set(), ideas)).toBeNull();
    expect(pasteParent(NODES, ["c", "b"], new Set(), ideas)).toBeNull();
    expect(pasteParent(NODES, ["a1"], new Set(["a1"]), ideas)).toBeNull();
    expect(pasteParent(NODES, [], new Set(), ideas)).toBeNull();
  });
});

describe("pasting", () => {
  beforeEach(() => {
    load();
    clearLastCanvasPoint();
  });

  it("free: centred on the pointer, one undo step, the pasted ideas selected", () => {
    const p = buildClipboard(NODES, EDGES, FILES, ["b"], "m1")!;
    setLastCanvasPoint({ x: 1000, y: 1000 });
    const r = s().pasteNodes(p);
    if (!r.ok) throw new Error(r.reason);
    const top = r.idMap.get("b")!;
    // The middle of the pasted branch lands on the pointer; the branch keeps its shape.
    const box = boundsOf(s().nodes.filter((n) => n.id === top || n.id === r.idMap.get("b1")));
    expect(Math.abs(box.x + box.width / 2 - 1000)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - 1000)).toBeLessThanOrEqual(1);
    expect(at(r.idMap.get("b1")!)).toEqual({ x: at(top).x + 260, y: at(top).y });
    expect(getChildIds(s().edges, top)).toEqual([r.idMap.get("b1")]);
    expect(s().selectedNodeIds).toEqual([top]);
    expect(r.files).toEqual([]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    s().undo();
    expect(s().nodes).toHaveLength(NODES.length);
  });

  it("free, again and again: each paste steps down-right instead of landing on the last", () => {
    const p = buildClipboard(NODES, EDGES, [], ["note"], "m1")!;
    const a = s().pasteNodes(p, { at: { x: 0, y: 500 } });
    const b = s().pasteNodes(p, { at: { x: 0, y: 500 } });
    if (!a.ok || !b.ok) throw new Error("paste failed");
    expect(at(b.topIds[0])).toEqual({ x: at(a.topIds[0]).x + 24, y: at(a.topIds[0]).y + 24 });
  });

  it("with nowhere to aim (outline view): next to where they were", () => {
    const r = s().pasteNodes(buildClipboard(NODES, EDGES, [], ["note"], "m1")!);
    if (!r.ok) throw new Error(r.reason);
    expect(at(r.topIds[0])).toEqual({ x: 940, y: 340 });
  });

  it("under an idea: each branch becomes its next child, below the others; a folded parent opens", () => {
    const p = buildClipboard(NODES, EDGES, FILES, ["b", "c"], "m1")!;
    const r = s().pasteNodes(p, { parentId: "a" });
    if (!r.ok) throw new Error(r.reason);
    const [b2, c2] = [r.idMap.get("b")!, r.idMap.get("c")!];
    expect(getChildIds(s().edges, "a")).toEqual(["a1", b2, c2]);
    expect(at(b2).x).toBe(520); // lined up with Particles
    expect(at(b2).y).toBeGreaterThanOrEqual(-100 + 40);
    expect(at(c2).y).toBeGreaterThanOrEqual(at(b2).y + 40);
    expect(at(r.idMap.get("b1")!).x - at(b2).x).toBe(260); // the branch kept its shape
    expect(s().nodes.find((n) => n.id === "a")!.data.collapsed).toBe(false);
    expect(r.parentId).toBe("a");
    expect(r.files).toEqual([{ attachmentId: "f2", nodeId: c2 }]);
  });

  it("refuses past the map's 2,000-idea limit, changing nothing", () => {
    const big = Array.from({ length: 1995 }, (_, i) => node(`n${i}`, "x", 0, i * 50));
    load(big, []);
    const p = buildClipboard(NODES, EDGES, [], ["r"], "m1")!;
    expect(s().pasteNodes(p)).toEqual({ ok: false, reason: "too-many" });
    expect(s().nodes).toHaveLength(1995);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it("does nothing on a view-only map", () => {
    useEditorStore.setState({ readOnly: true });
    expect(s().pasteNodes(buildClipboard(NODES, EDGES, [], ["c"], "m1")!)).toEqual({ ok: false, reason: "read-only" });
    useEditorStore.setState({ readOnly: false });
  });
});

describe("duplicate, cut, select all", () => {
  beforeEach(() => load());

  it("an idea under a parent: the copy comes right after it, below its branch; later ideas make room", () => {
    const r = s().duplicateSelection(["b"]);
    if (!r.ok) throw new Error(r.reason);
    const b2 = r.idMap.get("b")!;
    expect(getChildIds(s().edges, "r")).toEqual(["a", "b", b2, "c"]);
    expect(at(b2)).toEqual({ x: 260, y: 40 + 24 });
    expect(at(r.idMap.get("b1")!)).toEqual({ x: 520, y: 64 });
    expect(at("c").y).toBeGreaterThanOrEqual(64 + 40);
    expect(s().selectedNodeIds).toEqual([b2]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("two ideas side by side: each copy follows its own original", () => {
    const r = s().duplicateSelection(["b", "c"]);
    if (!r.ok) throw new Error(r.reason);
    expect(getChildIds(s().edges, "r")).toEqual(["a", "b", r.idMap.get("b"), "c", r.idMap.get("c")]);
  });

  it("any kind — a main idea or a sticky note goes just below and is listed right after", () => {
    const r = s().duplicateSelection(["note"]);
    if (!r.ok) throw new Error(r.reason);
    expect(at(r.topIds[0])).toEqual({ x: 900, y: 300 + 40 + 40 });
    const root = s().duplicateSelection(["r"]);
    if (!root.ok) throw new Error(root.reason);
    expect(getRootNodes(s().nodes, s().edges).map((n) => n.id).slice(0, 2)).toEqual(["r", root.topIds[0]]);
    expect(root.files.map((f) => f.attachmentId).sort()).toEqual(["f1", "f2"]);
  });

  it("the old one-idea duplicate still works the same way (and not on a main idea)", () => {
    expect(s().duplicateSubtree("r")).toBeNull();
    const id = s().duplicateSubtree("c")!;
    expect(getParentId(s().edges, id)).toBe("r");
    expect(s().nodes.find((n) => n.id === id)!.data.label).toBe("Poems");
  });

  it("cut takes the branch out (one undo step) and hands back what to put on the clipboard", () => {
    s().selectNode("b");
    const p = s().cutSelected()!;
    expect(p.nodes.map((n) => n.id)).toEqual(["b", "b1"]);
    expect(s().nodes.some((n) => n.id === "b" || n.id === "b1")).toBe(false);
    s().undo();
    expect(s().nodes).toHaveLength(NODES.length);
  });

  it("select all picks what's showing — folded ideas and other branches in focus mode left out — also when view-only", () => {
    useEditorStore.setState({ readOnly: true });
    expect(s().selectAll()).toBe(6);
    expect(s().selectedNodeIds).not.toContain("a1");
    useEditorStore.setState({ readOnly: false, focusedNodeId: "b" });
    s().selectAll();
    expect(s().selectedNodeIds).toEqual(["b", "b1"]);
  });
});
