import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";

import { useEditorStore } from "@/store/editor-store";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { makeRoom } from "@/lib/mindmap/make-room";
import { getChildIds } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const H = 44;
function node(id: string, x: number, y: number, data: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, measured: { width: 150, height: H }, data: { label: id, ...data } };
}
const edge = (source: string, target: string): MindmapEdge => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });

function load(nodes: MindmapNode[], edges: MindmapEdge[]) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges, updatedAt: "2024-01-01T00:00:00.000Z" });
}
const state = () => useEditorStore.getState();
const pos = (id: string) => state().nodes.find((n) => n.id === id)!.position;

// root → a, b, c on the right, 90px apart (Tidy's pitch); b has a child b1.
function tidyFan() {
  load(
    [node("root", 0, 0), node("a", 260, -90), node("b", 260, 0), node("b1", 520, 0), node("c", 260, 90)],
    [edge("root", "a"), edge("root", "b"), edge("b", "b1"), edge("root", "c")],
  );
}

function verticalOverlaps(ids: string[]) {
  const boxes = ids.map((id) => ({ id, top: pos(id).y, bottom: pos(id).y + H, x: pos(id).x }));
  return boxes.flatMap((a, i) =>
    boxes.slice(i + 1).filter((b) => a.x === b.x && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.id}/${b.id}`),
  );
}

describe("structural up/down on idea cards", () => {
  beforeEach(tidyFan);

  it("'+ below' on a middle child inserts right after it: order, room made, nothing overlaps", () => {
    const id = state().addDirectionalNode("b", "down")!;
    expect(getChildIds(state().edges, "root")).toEqual(["a", "b", id, "c"]);
    expect(pos(id)).toEqual({ x: 260, y: H + 24 });
    // c (and nothing above) moved down just enough: new bottom + 16
    expect(pos("c").y).toBe(H + 24 + H + 16);
    expect(pos("a").y).toBe(-90);
    expect(verticalOverlaps(["a", "b", id, "c"])).toEqual([]);
    expect(state().editingNodeId).toBe(id);
  });

  it("'+ above' on a middle child inserts right before it, clear of the previous sibling", () => {
    const id = state().addDirectionalNode("b", "up")!;
    expect(getChildIds(state().edges, "root")).toEqual(["a", id, "b", "c"]);
    expect(pos("a").y).toBe(-90); // the earlier sibling never moves
    expect(pos(id).y).toBe(-90 + H + 16);
    expect(verticalOverlaps(["a", id, "b", "c"])).toEqual([]);
  });

  it("make room moves a shifted sibling's whole subtree with it", () => {
    const before = pos("b1").y - pos("b").y;
    state().addDirectionalNode("a", "down");
    expect(pos("b").y).toBeGreaterThan(0);
    expect(pos("b1").y - pos("b").y).toBe(before);
    expect(pos("b1").x).toBe(520);
  });

  it("'+ above' on the first child moves nothing", () => {
    const id = state().addDirectionalNode("a", "up")!;
    expect(pos(id).y).toBe(-90 - H - 24);
    expect([pos("a").y, pos("b").y, pos("c").y]).toEqual([-90, 0, 90]);
  });

  it("on a root, up/down in its list (⇧⌘↑/↓) add a first/last child at that end of the stack", () => {
    const first = state().addDirectionalNode("root", "up", { inStack: true })!;
    expect(getChildIds(state().edges, "root")[0]).toBe(first);
    expect(pos(first).y).toBeLessThan(-90);
    expect(state().nodes.find((n) => n.id === first)!.data.branch).toBeUndefined();

    const last = state().addDirectionalNode("root", "down", { inStack: true })!;
    const children = getChildIds(state().edges, "root");
    expect(children[children.length - 1]).toBe(last);
    expect(pos(last).y).toBeGreaterThan(90);
  });

  it("Enter (addSiblingNode) uses the same insertion: spliced after, with room made", () => {
    const id = state().addSiblingNode("a")!;
    expect(getChildIds(state().edges, "root")).toEqual(["a", id, "b", "c"]);
    expect(verticalOverlaps(["a", id, "b", "c"])).toEqual([]);
  });

  it("each insertion is exactly one undo — including the siblings it moved", () => {
    const snapshot = JSON.stringify({ nodes: state().nodes, edges: state().edges });
    state().addDirectionalNode("b", "up");
    state().undo();
    expect(JSON.stringify({ nodes: state().nodes, edges: state().edges })).toBe(snapshot);
  });

  it("a top-to-bottom tree inserts along the row (x) instead", () => {
    load(
      [node("root", 0, 0, { layout: "TB" }), node("a", -200, 260), node("b", 0, 260), node("c", 200, 260)],
      [edge("root", "a"), edge("root", "b"), edge("root", "c")],
    );
    const id = state().addDirectionalNode("b", "down")!;
    expect(pos(id).y).toBe(260);
    expect(pos(id).x).toBeGreaterThan(0);
    expect(pos("c").x).toBeGreaterThanOrEqual(pos(id).x + 180 + 16);
    expect(getChildIds(state().edges, "root")).toEqual(["a", "b", id, "c"]);
  });

  it("stickies keep the linked-note behaviour for up/down", () => {
    load([node("s", 0, 0, { sticky: true })], []);
    const id = state().addDirectionalNode("s", "down")!;
    expect(state().edges.find((e) => e.target === id)?.data?.kind).toBe("link");
  });
});

describe("order-stable Tidy", () => {
  it("keeps an inserted sibling where it was inserted, and tidying twice changes nothing", () => {
    tidyFan();
    const id = state().addDirectionalNode("a", "down")!;
    state().applyLayout(computeTreeLayout(state().nodes, state().edges, "LR"), "LR");
    const order = getChildIds(state().edges, "root").sort((p, q) => pos(p).y - pos(q).y);
    expect(order).toEqual(["a", id, "b", "c"]);

    const once = JSON.stringify(state().nodes.map((n) => n.position));
    state().applyLayout(computeTreeLayout(state().nodes, state().edges, "LR"), "LR");
    expect(JSON.stringify(state().nodes.map((n) => n.position))).toBe(once);
  });

  it("follows the on-screen order even when it differs from creation order", () => {
    load(
      [node("root", 0, 0), node("late", 260, -200), node("early", 260, 200)],
      [edge("root", "early"), edge("root", "late")],
    );
    const p = computeTreeLayout(state().nodes, state().edges, "LR");
    expect(p.late.y).toBeLessThan(p.early.y);
  });
});

describe("makeRoom", () => {
  it("returns the same array when there's already room", () => {
    const nodes = [node("x", 0, 200)];
    expect(makeRoom(nodes, [], ["x"], 0, H, "y")).toBe(nodes);
  });
});

describe("Cmd/Ctrl+Arrow adds, plain arrows navigate", () => {
  beforeEach(() => {
    tidyFan();
    vi.stubGlobal("fetch", vi.fn());
    useEditorStore.setState({ selectedNodeId: "b", selectedNodeIds: ["b"] });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const press = (key: string, opts: Partial<KeyboardEventInit> = {}) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));

  it("Cmd+ArrowDown inserts a sibling after the selection", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    const count = state().nodes.length;
    press("ArrowDown", { metaKey: true });
    expect(state().nodes).toHaveLength(count + 1);
    expect(getChildIds(state().edges, "root")[2]).toBe(state().selectedNodeId);
  });

  it("Ctrl+ArrowRight adds a child; plain ArrowDown only moves the selection", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    const count = state().nodes.length;
    press("ArrowRight", { ctrlKey: true });
    expect(state().nodes).toHaveLength(count + 1);

    useEditorStore.setState({ selectedNodeId: "b", selectedNodeIds: ["b"], editingNodeId: null });
    press("ArrowDown");
    expect(state().nodes).toHaveLength(count + 1);
    expect(state().selectedNodeId).toBe("c");
  });
});

describe("root first/last child side", () => {
  it("a two-sided root uses the balancing side; an empty root still lands above/below", () => {
    load([node("root", 0, 0), node("L", -260, 0), node("R", 260, 0), node("R2", 260, 90)], [
      edge("root", "L"),
      edge("root", "R"),
      edge("root", "R2"),
    ]);
    const id = state().addDirectionalNode("root", "down", { inStack: true })!;
    expect(pos(id).x).toBeLessThan(-100); // left is the lighter side, in line with L
    expect(pos(id).y).toBeGreaterThan(0);

    load([node("solo", 0, 0)], []);
    const up = state().addDirectionalNode("solo", "up", { inStack: true })!;
    expect(pos(up).y).toBeLessThan(0);
    expect(pos(up).x).toBeGreaterThan(150); // beside it, as the first branch on the right
  });
});

describe("arrows from a focused node (React Flow's own nudge handler in the path)", () => {
  let nodeEl: HTMLDivElement;
  let nudges: number;

  beforeEach(() => {
    tidyFan();
    vi.stubGlobal("fetch", vi.fn());
    useEditorStore.setState({ selectedNodeId: "b", selectedNodeIds: ["b"], editingNodeId: null });
    // Stand-in for React Flow: a focused .react-flow__node whose own keydown
    // handler nudges on any arrow and marks the event handled.
    const flow = document.createElement("div");
    flow.className = "react-flow";
    nodeEl = document.createElement("div");
    nodeEl.className = "react-flow__node";
    nodeEl.dataset.id = "b";
    nodeEl.tabIndex = 0;
    flow.appendChild(nodeEl);
    const below = document.createElement("div");
    below.className = "react-flow__node";
    below.dataset.id = "c";
    below.tabIndex = 0;
    flow.appendChild(below);
    document.body.appendChild(flow);
    nudges = 0;
    nodeEl.addEventListener("keydown", (e) => {
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        nudges++;
      }
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  const pressOnNode = (key: string, opts: Partial<KeyboardEventInit> = {}) =>
    nodeEl.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));

  it("plain ArrowDown navigates and does not also nudge", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    nodeEl.focus();
    pressOnNode("ArrowDown");
    expect(state().selectedNodeId).toBe("c");
    expect(nudges).toBe(0);
    // focus follows, so React Flow's Enter-selects-focused-node agrees with the app
    expect((document.activeElement as HTMLElement).dataset.id).toBe("c");
  });

  it("Cmd+ArrowDown adds a sibling and does not nudge", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    const count = state().nodes.length;
    pressOnNode("ArrowDown", { metaKey: true });
    expect(state().nodes).toHaveLength(count + 1);
    expect(nudges).toBe(0);
  });

  it("Alt+Arrow is left to React Flow's keyboard nudge", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    const count = state().nodes.length;
    pressOnNode("ArrowDown", { altKey: true });
    expect(nudges).toBe(1);
    expect(state().selectedNodeId).toBe("b");
    expect(state().nodes).toHaveLength(count);
  });
});
