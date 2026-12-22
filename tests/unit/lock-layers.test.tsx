import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

// 3-1 (C13-slim): a locked idea keeps its place and size whatever happens around it,
// can't be deleted, and still takes everything else; layers change one step at a time.
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { deleteNodesOnlyWithUndo, deleteNodeWithUndo, deleteSelectedWithUndo } from "@/lib/mindmap/delete-with-undo";
import type { MindmapEdge, MindmapNode as MindmapNodeType } from "@/types/mindmap";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
    constructor() {}
  } as unknown as typeof DOMMatrixReadOnly;
});

const st = () => useEditorStore.getState();
const node = (id: string, x: number, y: number, data: Partial<MindmapNodeType["data"]> = {}): MindmapNodeType => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  measured: { width: 120, height: 40 },
  data: { label: id, ...data },
});
const branch = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const at = (id: string) => st().nodes.find((n) => n.id === id)!;
const pos = (id: string) => at(id).position;
const history = () => useHistoryStore.getState().past.length;

// r ─ a ─ k(locked) ;  r ─ b ;  free(locked, sized)
function load(readOnly = false) {
  st().loadMindmap({
    id: "m1",
    title: "Trip",
    nodes: [
      node("r", 0, 0),
      node("a", 300, -60),
      node("k", 600, -60, { locked: true }),
      node("b", 300, 60),
      { ...node("free", 900, 400, { locked: true, sticky: true }), width: 200, height: 200 },
    ],
    edges: [branch("r", "a"), branch("a", "k"), branch("r", "b")],
    updatedAt: new Date().toISOString(),
  });
  useHistoryStore.getState().reset();
  useEditorStore.setState({ readOnly });
}

beforeEach(() => {
  toastMock.mockReset();
  load();
});
afterEach(cleanup);

describe("Lock / Unlock", () => {
  it("one step to undo; unlocking leaves no trace in the idea", () => {
    expect(st().setLocked(["a", "b"], true)).toBe(2);
    expect([at("a").data.locked, at("b").data.locked]).toEqual([true, true]);
    expect(history()).toBe(1);
    expect(st().setLocked(["a"], false)).toBe(1);
    expect("locked" in at("a").data).toBe(false);
    act(() => st().undo());
    expect(at("a").data.locked).toBe(true);
  });

  it("already so, or a view-only map: nothing changes, nothing to undo", () => {
    expect(st().setLocked(["k"], true)).toBe(0);
    expect(st().setLocked(["gone"], false)).toBe(0);
    useEditorStore.setState({ readOnly: true });
    expect(st().setLocked(["a"], true)).toBe(0);
    expect(history()).toBe(0);
  });
});

describe("a locked idea stays where it is, at its size", () => {
  it("dragging its parent's branch: the rest of the branch moves, it doesn't", () => {
    act(() => st().moveNodesBy({ a: { x: 300, y: -60 }, k: { x: 600, y: -60 } }, { x: 40, y: 40 }));
    expect(pos("a")).toEqual({ x: 340, y: -20 });
    expect(pos("k")).toEqual({ x: 600, y: -60 });
  });

  it("Tidy: everything else is laid out", () => {
    act(() => st().applyLayout({ r: { x: 0, y: 0 }, a: { x: 250, y: -80 }, k: { x: 500, y: -80 }, free: { x: 0, y: 0 } }));
    expect(pos("a")).toEqual({ x: 250, y: -80 });
    expect(pos("k")).toEqual({ x: 600, y: -60 });
    expect(pos("free")).toEqual({ x: 900, y: 400 });
  });

  it("Arrange: the others line up with it; it doesn't move", () => {
    st().setSelectedNodeIds(["b", "k"]);
    // Left would line up on b itself (only k would move); right lines b up with k.
    expect(st().alignSelected("left")).toBe(false);
    expect(st().alignSelected("right")).toBe(true);
    expect(pos("b").x).toBe(600);
    expect(pos("k")).toEqual({ x: 600, y: -60 });
  });

  it("Arrange with only locked ideas chosen: nothing to do, nothing to undo", () => {
    st().setSelectedNodeIds(["k", "free"]);
    expect(st().alignSelected("top")).toBe(false);
    expect(history()).toBe(0);
  });

  it("moving its branch under another idea: the branch moves, it stays (still in the branch)", () => {
    expect(st().reparentNode("a", "b")).toBe(true);
    expect(pos("a")).not.toEqual({ x: 300, y: -60 });
    expect(pos("k")).toEqual({ x: 600, y: -60 });
    expect(st().edges.some((e) => e.source === "a" && e.target === "k")).toBe(true);
  });

  it("making room for a new sibling doesn't push it", () => {
    st().loadMindmap({
      id: "m1",
      title: "Trip",
      nodes: [node("r", 0, 0), node("a", 300, 0), node("k", 300, 60, { locked: true })],
      edges: [branch("r", "a"), branch("r", "k")],
      updatedAt: new Date().toISOString(),
    });
    expect(st().insertSibling("a", "after")).not.toBeNull();
    expect(pos("k")).toEqual({ x: 300, y: 60 });
  });

  it("a resize through React Flow, Fit to text, or a corner drag's text size: refused, nothing to undo", () => {
    act(() => st().onNodesChange([{ type: "dimensions", id: "free", dimensions: { width: 500, height: 500 }, resizing: true, setAttributes: true }]));
    expect([at("free").width, at("free").height]).toEqual([200, 200]);
    st().setResizedFontSize("free", 40);
    expect(at("free").data.fontSize).toBeUndefined();
    // A resized idea could fit its text again — not while locked.
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "k" ? { ...n, width: 320, height: 90 } : n)) }));
    expect(st().fitNodeToText("k")).toBe(false);
    expect([at("k").width, at("k").height]).toEqual([320, 90]);
    expect(history()).toBe(0);
    st().setLocked(["k"], false);
    expect(st().fitNodeToText("k")).toBe(true);
  });

  it("Duplicate: the copy arrives unlocked, on the default layer, placed as usual", () => {
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "free" ? { ...n, zIndex: 3 } : n)) }));
    expect(st().duplicateSelection(["free"]).ok).toBe(true);
    const copy = st().nodes[st().nodes.length - 1];
    expect(copy.id).not.toBe("free");
    expect(copy.data.locked).toBeUndefined();
    expect(copy.zIndex).toBeUndefined();
    expect(copy.position).not.toEqual(pos("free"));
    expect(pos("free")).toEqual({ x: 900, y: 400 });
  });

  it("everything else still changes it: label, colour, a note", () => {
    st().updateNodeLabel("k", "Kept");
    st().updateNodeStyle("k", { color: "#10b981" });
    expect(at("k").data).toMatchObject({ label: "Kept", color: "#10b981", locked: true });
  });

  it("whole-map changes can move it: Undo, a collaborator, an import, opening the map", () => {
    st().setLocked(["a"], true); // a locked, from where it was dragged before
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "k" ? { ...n, position: { x: 1, y: 1 } } : n)) }));
    expect(pos("k")).toEqual({ x: 1, y: 1 }); // setState is not an action: no guard
    act(() => st().applyRemoteContent(st().nodes.map((n) => (n.id === "k" ? { ...n, position: { x: 7, y: 7 } } : n)), st().edges));
    expect(pos("k")).toEqual({ x: 7, y: 7 });
    act(() => st().replaceContent(st().nodes.map((n) => (n.id === "k" ? { ...n, position: { x: 8, y: 8 } } : n)), st().edges));
    expect(pos("k")).toEqual({ x: 8, y: 8 });
    act(() => st().undo());
    expect(pos("k")).toEqual({ x: 7, y: 7 });
  });
});

describe("Bring to front / Send to back", () => {
  it("one step each; the map's own order (outline, exports) never changes", () => {
    const order = st().nodes.map((n) => n.id);
    expect(st().bringToFront(["a"])).toBe(true);
    expect(at("a").zIndex).toBe(1);
    expect(st().sendToBack(["b", "r"])).toBe(true);
    expect([at("r").zIndex, at("b").zIndex]).toEqual([-2, -1]);
    expect(st().nodes.map((n) => n.id)).toEqual(order);
    expect(history()).toBe(2);
    act(() => st().undo());
    expect(at("b").zIndex).toBeUndefined();
  });

  it("already there, or view-only: false, nothing to undo", () => {
    st().bringToFront(["a"]);
    expect(st().bringToFront(["a"])).toBe(false);
    useEditorStore.setState({ readOnly: true });
    expect(st().sendToBack(["b"])).toBe(false);
    expect(history()).toBe(1);
  });

  it("a locked idea can still change layer", () => {
    expect(st().sendToBack(["free"])).toBe(true);
    expect(at("free").zIndex).toBe(-1);
  });
});

describe("deleting around locked ideas", () => {
  it("a branch: the rest goes; the locked idea stays, on its own; Undo brings all back", () => {
    deleteNodeWithUndo("a");
    expect(st().nodes.map((n) => n.id)).toEqual(["r", "k", "b", "free"]);
    expect(st().edges.some((e) => e.target === "k")).toBe(false);
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted · 1 locked idea stayed", expect.objectContaining({ action: expect.anything() }));
    act(() => st().undo());
    expect(st().nodes).toHaveLength(5);
  });

  it("the locked idea itself: nothing goes, nothing to undo — and it says why", () => {
    deleteNodeWithUndo("k");
    expect(st().nodes).toHaveLength(5);
    expect(history()).toBe(0);
    expect(toastMock).toHaveBeenLastCalledWith("It's locked — unlock it to delete it");
  });

  it("a selection: the unlocked ones go; locked ones stay, still selected", () => {
    st().setSelectedNodeIds(["b", "k", "free"]);
    deleteSelectedWithUndo();
    expect(st().nodes.map((n) => n.id)).toEqual(["r", "a", "k", "free"]);
    expect(st().selectedNodeIds).toEqual(["k", "free"]);
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted · 2 locked ideas stayed", expect.anything());
  });

  it("a selection of locked ideas only", () => {
    st().setSelectedNodeIds(["k", "free"]);
    deleteSelectedWithUndo();
    expect(st().nodes).toHaveLength(5);
    expect(history()).toBe(0);
    expect(toastMock).toHaveBeenLastCalledWith("2 ideas are locked — unlock them to delete them");
  });

  it("Delete, keep its ideas: locked ones stay; the count is what went", () => {
    deleteNodesOnlyWithUndo(["a", "k", "b"]);
    expect(st().nodes.map((n) => n.id)).toEqual(["r", "k", "free"]);
    expect(st().edges.some((e) => e.source === "r" && e.target === "k")).toBe(true); // moved up
    expect(toastMock).toHaveBeenLastCalledWith("2 ideas deleted — their ideas moved up · 1 locked idea stayed", expect.anything());
  });

  it("the Delete key on several ideas: the same message, locked ones counted", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().setSelectedNodeIds(["b", "k", "free"]);
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true })));
    expect(st().nodes.map((n) => n.id)).toEqual(["r", "a", "k", "free"]);
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted · 2 locked ideas stayed", expect.anything());
  });

  it("Delete, keep its ideas, on a locked idea only: nothing goes, nothing to undo", () => {
    deleteNodesOnlyWithUndo(["k"]);
    expect(st().nodes).toHaveLength(5);
    expect(history()).toBe(0);
    expect(toastMock).toHaveBeenLastCalledWith("It's locked — unlock it to delete it");
  });

  it("with nothing locked, the messages are as they were", () => {
    deleteNodeWithUndo("b");
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted", expect.anything());
    st().setSelectedNodeIds(["r"]);
    deleteSelectedWithUndo();
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted · 1 locked idea stayed", expect.anything());
  });
});

describe("on the canvas", () => {
  function renderCanvas() {
    const { nodes, edges } = st();
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={{ mindmapNode: MindmapNode }} />
        </div>
      </ReactFlowProvider>,
    );
  }
  const badge = (root: ParentNode, id: string) => root.querySelector(`[data-id="${id}"] [data-node-chrome="lock"]`);
  const corners = (root: ParentNode, id: string) => root.querySelectorAll(`[data-id="${id}"] .react-flow__resize-control`).length;

  it("a locked idea shows a lock (visible when selected) that unlocks; no resize corners", () => {
    st().setSelectedNodeIds(["free", "b"]);
    const { container } = renderCanvas();
    const lock = badge(container, "free") as HTMLButtonElement;
    expect(lock.getAttribute("aria-label")).toBe("Locked — click to unlock");
    expect(lock.className.split(" ")).toContain("opacity-100"); // shown, not only on hover
    expect(corners(container, "free")).toBe(0);
    expect(corners(container, "b")).toBeGreaterThan(0);
    expect(badge(container, "b")).toBeNull();
    act(() => fireEvent.click(lock));
    expect("locked" in at("free").data).toBe(false);
  });

  it("every kind of idea: locked, no corners to resize by; unlocked, the corners as before", () => {
    const kinds: Record<string, Partial<MindmapNodeType["data"]>> = { card: {}, text: { textOnly: true }, sticky: { sticky: true }, image: { imageOnly: true } };
    const nodes = Object.entries(kinds).flatMap(([kind, data], i) => [
      node(`${kind}-locked`, 0, i * 200, { ...data, locked: true }),
      node(`${kind}-free`, 400, i * 200, data),
    ]);
    st().loadMindmap({ id: "m1", title: "Kinds", nodes, edges: [], updatedAt: new Date().toISOString() });
    st().setSelectedNodeIds(nodes.map((n) => n.id));
    const { container } = renderCanvas();
    for (const kind of Object.keys(kinds)) {
      expect([kind, corners(container, `${kind}-locked`), !!badge(container, `${kind}-locked`)]).toEqual([kind, 0, true]);
      expect([kind, corners(container, `${kind}-free`) > 0, !!badge(container, `${kind}-free`)]).toEqual([kind, true, false]);
    }
  });

  it("view-only: no lock to click", () => {
    useEditorStore.setState({ readOnly: true });
    const { container } = renderCanvas();
    expect(badge(container, "free")).toBeNull();
  });
});
