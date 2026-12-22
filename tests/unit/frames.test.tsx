import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider, useStoreApi } from "@xyflow/react";
import { useEffect } from "react";

// 3-3 (C12-v1): a frame is a titled, tinted region drawn under the ideas. It's never
// part of the tree; moving it moves what's in it (each once, with its branch).
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));
const seen = vi.hoisted(() => ({
  flow: [] as Record<string, unknown>[],
  mini: [] as Record<string, unknown>[],
  resize: [] as Record<string, unknown>[],
}));
vi.mock("@xyflow/react", async (importOriginal) => {
  const rf = await importOriginal<typeof import("@xyflow/react")>();
  const { createElement } = await import("react");
  return {
    ...rf,
    ReactFlow: (props: Parameters<typeof rf.ReactFlow>[0]) => {
      seen.flow.push(props as Record<string, unknown>);
      return createElement(rf.ReactFlow, props);
    },
    MiniMap: (props: Parameters<typeof rf.MiniMap>[0]) => {
      seen.mini.push(props as Record<string, unknown>);
      return createElement(rf.MiniMap, props);
    },
    NodeResizeControl: (props: Parameters<typeof rf.NodeResizeControl>[0]) => {
      seen.resize.push(props as Record<string, unknown>);
      return createElement(rf.NodeResizeControl, props);
    },
  };
});

import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { CanvasContextMenu } from "@/components/editor/canvas-context-menu";
import { InsertMenu } from "@/components/editor/toolbar/insert-menu";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { deleteNodeWithUndo } from "@/lib/mindmap/delete-with-undo";
import {
  FRAME_DEFAULT_SIZE,
  FRAME_MAX_SIDE,
  FRAME_PAD,
  FRAME_TITLE_SPACE,
  frameAround,
  frameContents,
  frameZ,
  isFrame,
} from "@/lib/mindmap/frames";
import { DRAGGING_Z, FIND_DIM, FOCUS_DIM, stackedZ, withSelectionAndDim } from "@/lib/mindmap/dim";
import { consumeEditClickPoint, setEditClickPoint } from "@/lib/mindmap/canvas-cursor";
import { collapsedIds, getHiddenIds, getRootNodes } from "@/lib/mindmap/tree-utils";
import { findDropTarget } from "@/lib/mindmap/structure";
import { bringToFront, planRemoval, sendToBack } from "@/lib/mindmap/layers";
import { isFreeItem } from "@/lib/mindmap/layout-forest";
import { displayLabel } from "@/lib/mindmap/node-label";
import { ideaAriaLabel } from "@/lib/mindmap/aria";
import { styleOf } from "@/lib/mindmap/copy-style";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { mindmapContentSchema, storedContentSchema } from "@/lib/validations/mindmap";
import { exportToJson } from "@/lib/export/to-json";
import { parseJsonImport } from "@/lib/export/from-json";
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
const idea = (id: string, x: number, y: number, data: Partial<MindmapNodeType["data"]> = {}): MindmapNodeType => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  measured: { width: 120, height: 40 },
  data: { label: id, ...data },
});
const frame = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  data: Partial<MindmapNodeType["data"]> = {},
): MindmapNodeType => ({ id, type: "mindmapNode", position: { x, y }, width, height, data: { label: "", frame: true, ...data } });
const branch = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const link = (s: string, t: string): MindmapEdge => ({ ...branch(s, t), id: `l_${s}_${t}`, data: { kind: "link" } });
const at = (id: string) => st().nodes.find((n) => n.id === id);
const pos = (id: string) => at(id)!.position;
const history = () => useHistoryStore.getState().past.length;

function load(nodes: MindmapNodeType[], edges: MindmapEdge[] = [], readOnly = false) {
  st().loadMindmap({ id: "m1", title: "Trip", nodes, edges, updatedAt: new Date().toISOString() });
  useHistoryStore.getState().reset();
  useEditorStore.setState({ readOnly, editingNodeId: null, copiedStyle: null });
}

beforeEach(() => {
  toastMock.mockReset();
  load([idea("a", 100, 100), idea("b", 300, 200), frame("F", 0, 0, 600, 400, { label: "ပုဂံ Bagan" })]);
});
afterEach(() => {
  cleanup();
  seen.flow = [];
  seen.mini = [];
  seen.resize = [];
});

describe("frames.ts", () => {
  it("isFrame: only data.frame === true", () => {
    expect(isFrame(frame("f", 0, 0, 10, 10))).toBe(true);
    expect(isFrame(idea("i", 0, 0))).toBe(false);
    expect(isFrame(idea("i", 0, 0, { frame: false }))).toBe(false);
    expect(isFrame(undefined)).toBe(false);
  });

  it("frameAround leaves room all round, and for the title on top", () => {
    expect(frameAround({ x: 0, y: 0, width: 100, height: 50 })).toEqual({
      x: -FRAME_PAD,
      y: -FRAME_PAD - FRAME_TITLE_SPACE,
      width: 100 + 2 * FRAME_PAD,
      height: 50 + 2 * FRAME_PAD + FRAME_TITLE_SPACE,
    });
    expect([FRAME_PAD, FRAME_TITLE_SPACE]).toEqual([32, 36]);
  });

  it("a frame's size: what's stored, else 480 × 320", () => {
    expect(getNodeSize(frame("f", 0, 0, 600, 400))).toEqual({ width: 600, height: 400 });
    expect(getNodeSize({ ...frame("f", 0, 0, 1, 1), width: undefined, height: undefined })).toEqual(FRAME_DEFAULT_SIZE);
    expect(FRAME_DEFAULT_SIZE).toEqual({ width: 480, height: 320 });
  });

  it("what a dragged frame carries: ideas whose centre is in it, frames wholly in it — never what's dragged", () => {
    const nodes = [
      frame("F", 0, 0, 600, 400),
      idea("in", 100, 100), // centre (160, 120)
      idea("edge", 540, 50), // centre (600, 70): on the edge counts
      idea("half", 560, 50), // centre (620, 70): outside, though it overlaps
      idea("above", 100, -30), // centre (160, -10)
      frame("G", 300, 250, 200, 100), // wholly inside
      frame("H", 500, 300, 200, 200), // sticks out at the bottom right
      frame("K", -50, -50, 100, 100), // sticks out at the top left
      idea("low", 100, 390), // top inside, centre (160, 410) not
      idea("tiny", 130, 105), // centre (190, 125): in F, and over `in`
      idea("dragged", 200, 200),
    ];
    expect(frameContents(nodes, ["F", "dragged"]).sort()).toEqual(["G", "edge", "in", "tiny"]);
    expect(frameContents(nodes, ["in"])).toEqual([]); // no frame dragged: an idea carries nothing
    // Two frames dragged that overlap: each idea once.
    const two = [frame("A", 0, 0, 300, 300), frame("B", 100, 100, 300, 300), idea("both", 150, 150)];
    expect(frameContents(two, ["A", "B"])).toEqual(["both"]);
  });

  it("frames stack under every idea and line, a bigger frame under a smaller one", () => {
    const lowestIdea = stackedZ(-1_000_000, false);
    for (const [w, h] of [
      [10, 10],
      [480, 320],
      [10_000, 10_000],
      [50_000, 50_000],
      [0, 0],
    ]) {
      expect(frameZ(w, h, true)).toBeLessThan(lowestIdea);
      expect(frameZ(w, h, true)).toBeLessThan(0);
    }
    expect(frameZ(600, 400, false)).toBeLessThan(frameZ(300, 200, false));
    // Selected lifts it by one — never above a frame one step smaller.
    expect(frameZ(500, 500, true)).toBe(frameZ(500, 500, false) + 1);
    expect(frameZ(500, 500, true)).toBeLessThan(frameZ(499, 499, false));
    // Past the most a map stores, all the same.
    expect(frameZ(20_000, 20_000, false)).toBe(frameZ(FRAME_MAX_SIDE, FRAME_MAX_SIDE, false));
    expect(frameZ(FRAME_MAX_SIDE, FRAME_MAX_SIDE, false)).toBe(-3_000_000);
  });
});

describe("adding a frame (Insert ▸ Frame, ⌥⌘G)", () => {
  it("around the selected ideas: first in the map, titled by typing, one step to undo", () => {
    st().setSelectedNodeIds(["a", "b"]);
    const id = st().addFrame()!;
    const f = at(id)!;
    // a (100,100)–(220,140), b (300,200)–(420,240): 320 × 140 at (100, 100).
    expect(f.position).toEqual({ x: 100 - 32, y: 100 - 32 - 36 });
    expect([f.width, f.height]).toEqual([320 + 64, 140 + 64 + 36]);
    expect(f.data).toEqual({ label: "", frame: true });
    expect(st().nodes[0].id).toBe(id);
    expect([st().selectedNodeIds, st().selectedNodeId, st().editingNodeId]).toEqual([[id], id, id]);
    expect(st().dirty).toBe(true);
    expect(history()).toBe(1);
    act(() => st().undo());
    expect(at(id)).toBeUndefined();
  });

  it("nothing selected: an empty frame, 480 × 320, centred where asked", () => {
    st().setSelectedNodeIds([]);
    const id = st().addFrame({ x: 1000, y: 1000 })!;
    expect(at(id)!.position).toEqual({ x: 1000 - 240, y: 1000 - 160 });
    expect([at(id)!.width, at(id)!.height]).toEqual([480, 320]);
  });

  it("a folded idea in the selection doesn't stretch it", () => {
    load([idea("r", 0, 0, { collapsed: true }), idea("hid", 5000, 5000), idea("c", 200, 0)], [branch("r", "hid")]);
    st().setSelectedNodeIds(["r", "hid", "c"]);
    const f = at(st().addFrame()!)!;
    expect([f.width, f.height]).toEqual([320 + 64, 40 + 64 + 36]);
  });

  it("never bigger than a map stores (10,000 each way)", () => {
    load([idea("w", 0, 0), idea("e", 20_000, 20_000)]);
    st().setSelectedNodeIds(["w", "e"]);
    const f = at(st().addFrame()!)!;
    expect([f.width, f.height]).toEqual([FRAME_MAX_SIDE, FRAME_MAX_SIDE]);
    expect(() => storedContentSchema.parse({ nodes: st().nodes, edges: [] })).not.toThrow();
  });

  it("view-only: nothing", () => {
    load([idea("a", 0, 0)], [], true);
    st().setSelectedNodeIds(["a"]);
    expect(st().addFrame()).toBeNull();
    expect(st().nodes).toHaveLength(1);
    expect(history()).toBe(0);
  });
});

describe("a frame is never part of the tree", () => {
  it("never a root (outline, Tidy, exports) — what an older build hung off it is", () => {
    load(
      [frame("F", 0, 0, 600, 400), idea("r", 0, 0), idea("c", 0, 0), idea("old", 50, 50), idea("linked", 0, 0)],
      [branch("r", "c"), branch("F", "old"), link("r", "linked")],
    );
    // A line to an idea (a link, not a branch) still leaves it a primary idea.
    expect(getRootNodes(st().nodes, st().edges).map((n) => n.id)).toEqual(["r", "old", "linked"]);
  });

  it("no branch, sibling or line from or to it; no history for a refusal", () => {
    load([frame("F", 0, 0, 600, 400), idea("a", 100, 100), idea("b", 300, 100), idea("c", 900, 100)], [link("a", "b")]);
    const before = { nodes: st().nodes, edges: st().edges };
    expect(st().addChildNode("F")).toBeNull();
    expect(st().addSiblingNode("F")).toBeNull();
    expect(st().insertSibling("F", "after")).toBeNull();
    expect(st().insertSibling("F", "before")).toBeNull();
    expect(st().addDirectionalNode("F", "right")).toBeNull();
    expect(st().addDirectionalNode("F", "down")).toBeNull();
    expect(st().addLinkedNode("F", { x: 0, y: 0 })).toBeNull();
    expect(st().addLinkEdge("F", "a")).toBeNull();
    expect(st().addLinkEdge("a", "F")).toBeNull();
    st().reconnectLinkEdge("l_a_b", "a", "F");
    st().reconnectLinkEdge("l_a_b", "F", "b");
    expect(st().reparentNode("F", "a")).toBe(false);
    expect(st().reparentNode("a", "F")).toBe(false);
    expect(st().startConnecting("F")).toBe(false);
    expect(st().connectFromId).toBeNull();
    expect([st().nodes, st().edges]).toEqual([before.nodes, before.edges]);
    expect(history()).toBe(0);
    // The ideas are still joined as before.
    expect(st().addLinkEdge("a", "c")).not.toBeNull();
    expect(st().reparentNode("c", "a")).toBe(true);
  });

  it("a frame an older build put under an idea gets no sibling from here either", () => {
    load([idea("p", 0, 0), frame("F", 300, 0, 400, 300), idea("q", 300, 400)], [branch("p", "F"), branch("p", "q")]);
    expect(st().insertSibling("F", "after")).toBeNull();
    expect(st().insertSibling("F", "before")).toBeNull();
    expect(st().addSiblingNode("F")).toBeNull();
    expect(st().nodes).toHaveLength(3);
    expect(st().insertSibling("q", "after")).not.toBeNull(); // its idea siblings still can
  });

  it("Connect selected joins the ideas chosen with a frame, and leaves the frame out", () => {
    load([frame("F", 0, 0, 600, 400), idea("a", 100, 100), idea("b", 300, 100)]);
    st().setSelectedNodeIds(["F", "a", "b"]);
    expect(st().connectSelectedNodes()).toBe(1);
    expect(st().edges.map((e) => [e.source, e.target])).toEqual([["a", "b"]]);
    st().setSelectedNodeIds(["a", "b", "F"]); // the frame last ("primary")
    expect(st().connectSelectedNodes()).toBe(0);
  });

  it("an idea dropped on a frame isn't put under it", () => {
    const nodes = [frame("F", 0, 0, 600, 400), idea("p", 100, 100), idea("d", 900, 0)];
    expect(findDropTarget(nodes, [], "d", { x: 300, y: 300 }, new Set())).toBeNull();
    expect(findDropTarget(nodes, [], "d", { x: 150, y: 120 }, new Set())).toBe("p");
  });

  it("a frame folded by an older build hides nothing", () => {
    const nodes = [frame("F", 0, 0, 600, 400, { collapsed: true }), idea("old", 50, 50), idea("r", 0, 0, { collapsed: true }), idea("k", 0, 0)];
    const edges = [branch("F", "old"), branch("r", "k")];
    expect(collapsedIds(nodes)).toEqual(["r"]);
    expect([...getHiddenIds(nodes, edges)]).toEqual(["k"]);
  });

  it("deleting a frame takes only the frame — the ideas in it, and anything hung off it, stay", () => {
    load([frame("F", 0, 0, 600, 400), idea("a", 100, 100), idea("old", 50, 50), idea("r", 900, 0), idea("k", 900, 100)], [branch("F", "old"), branch("r", "k")]);
    expect(planRemoval(st().nodes, st().edges, ["F"], true).remove).toEqual(new Set(["F"]));
    expect(planRemoval(st().nodes, st().edges, ["r"], true).remove).toEqual(new Set(["r", "k"]));
    deleteNodeWithUndo("F");
    expect(st().nodes.map((n) => n.id)).toEqual(["a", "old", "r", "k"]);
    expect(toastMock).toHaveBeenLastCalledWith("Frame deleted — its ideas stay", expect.anything());
    act(() => st().undo());
    expect(at("F")).toBeDefined();
    deleteNodeWithUndo("a");
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted", expect.anything());
    deleteNodeWithUndo("r", "Gone");
    expect(toastMock).toHaveBeenLastCalledWith("Gone", expect.anything());
  });

  it("Bring to front / Send to back leave frames where they are, and don't count them", () => {
    const nodes = [frame("F", 0, 0, 600, 400), idea("a", 0, 0), idea("b", 0, 0)];
    expect(bringToFront(nodes, ["F"])).toBeNull();
    expect(sendToBack(nodes, ["F"])).toBeNull();
    expect(bringToFront(nodes, ["F", "b"])).toBeNull(); // b is already above a
    expect(bringToFront(nodes, ["a", "F"])).toEqual({ a: 1 });
    expect(sendToBack(nodes, ["b"])).toEqual({ b: -1 });
  });

  it("lining up the selection leaves a frame in it where it is", () => {
    load([frame("F", 0, 0, 600, 400), idea("a", 100, 100), idea("b", 300, 200)]);
    st().setSelectedNodeIds(["F", "a", "b"]);
    expect(st().alignSelected("right")).toBe(true);
    expect(pos("F")).toEqual({ x: 0, y: 0 });
    expect([pos("a").x, pos("b").x]).toEqual([300, 300]);
    st().setSelectedNodeIds(["F", "a"]);
    expect(st().alignSelected("left")).toBe(false); // one idea: nothing to line up
  });
});

describe("on the canvas", () => {
  function renderCanvas() {
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <MindmapCanvas endpoint="/api/mindmaps/m1" />
        </div>
      </ReactFlowProvider>,
    );
  }
  const flow = () => seen.flow.at(-1)!;
  const shown = (id: string) => (flow().nodes as MindmapNodeType[]).find((n) => n.id === id)!;
  type Drag = (event: unknown, node: MindmapNodeType, nodes: MindmapNodeType[]) => void;
  function drag(ids: string[], dx: number, dy: number, altKey = false) {
    const moving = ids.map(shown);
    const anchor = moving[0];
    act(() => (flow().onNodeDragStart as Drag)({ altKey }, anchor, moving));
    const moved = { ...anchor, position: { x: anchor.position.x + dx, y: anchor.position.y + dy } };
    act(() => (flow().onNodeDragStop as Drag)({ altKey }, moved, moving));
  }

  // F holds `in` (whose branch reaches out to `kid`), frame G with `gin`, and the
  // folded `fold` (its `hid` rides with it). `hid2` lies in F but is folded into
  // `outer`, outside it — it stays with `outer`.
  function loadFramed() {
    load(
      [
        frame("F", 0, 0, 600, 400, { label: "ပုဂံ Bagan" }),
        idea("in", 100, 100),
        idea("kid", 800, 100),
        idea("out", 700, 300),
        idea("half", 560, 50),
        frame("G", 300, 250, 200, 100),
        idea("gin", 320, 270),
        idea("fold", 100, 250, { collapsed: true }),
        idea("hid", 150, 300),
        idea("outer", 900, 300, { collapsed: true }),
        idea("hid2", 200, 330),
      ],
      [branch("in", "kid"), branch("fold", "hid"), branch("outer", "hid2")],
    );
  }

  it("a frame lies under everything, lets the pointer through, and is read as a frame", () => {
    loadFramed();
    st().setSelectedNodeIds(["G"]);
    renderCanvas();
    const f = shown("F");
    expect(f.zIndex).toBe(frameZ(600, 400, false));
    expect(f.style?.pointerEvents).toBe("none");
    expect(shown("G").zIndex).toBe(frameZ(200, 100, true));
    expect(shown("in").zIndex ?? 0).toBe(stackedZ(0, false)); // an idea as before
    expect(f.draggable).not.toBe(false);
    expect(f.ariaLabel).toBe("Frame: ပုဂံ Bagan");
    expect(f.domAttributes).toEqual({ "aria-roledescription": "frame" });
    expect(shown("in").domAttributes).toEqual({ "aria-roledescription": "idea" });
    const colour = seen.mini.at(-1)!.nodeColor as (n: MindmapNodeType) => string;
    expect(colour(f)).toBe("rgba(148, 163, 184, 0.18)");
    expect(colour(shown("in"))).toBe("#94a3b8");
  });

  it("a selected frame's pill sits above every idea, not under the canvas; an idea's is as before", async () => {
    loadFramed();
    st().setSelectedNodeIds(["F"]);
    const { container } = renderCanvas();
    const pill = await screen.findByRole("toolbar", { name: "Idea tools" });
    const wrapper = pill.closest<HTMLElement>(".react-flow__node-toolbar")!;
    expect(Number(wrapper.style.zIndex)).toBe(DRAGGING_Z - 1);
    expect(Number(wrapper.style.zIndex)).toBeGreaterThan(stackedZ(1_000_000, true));
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toContain("Change color");
    act(() => st().setSelectedNodeIds(["in"]));
    const ideaPill = await screen.findByRole("toolbar", { name: "Idea tools" });
    expect(Number(ideaPill.closest<HTMLElement>(".react-flow__node-toolbar")!.style.zIndex)).toBeLessThan(10);
    expect(container).toBeTruthy();
  });

  it("focus and Find fade a frame like an idea; it still lets the pointer through", () => {
    const f = frame("F", 0, 0, 600, 400);
    const [found] = withSelectionAndDim([f], new Set(), null, new Set(["other"]));
    expect(found.style).toMatchObject({ opacity: FIND_DIM, pointerEvents: "none" });
    const [focused] = withSelectionAndDim([f], new Set(), new Set(["other"]), null);
    expect(focused.style).toMatchObject({ opacity: FOCUS_DIM, pointerEvents: "none" });
    const [plain] = withSelectionAndDim([{ ...f, style: { color: "red" } }], new Set(["F"]), null, null);
    expect(plain.style).toEqual({ color: "red", opacity: undefined, pointerEvents: "none" });
    expect([plain.selected, plain.zIndex]).toEqual([true, frameZ(600, 400, true)]);
  });

  it("a locked frame can't be dragged", () => {
    load([frame("F", 0, 0, 600, 400, { locked: true }), idea("a", 100, 100)]);
    renderCanvas();
    expect(shown("F").draggable).toBe(false);
    expect(shown("F").zIndex).toBe(frameZ(600, 400, false));
  });

  it("moving a frame moves what's in it, each once, with its branch — and nothing else", () => {
    loadFramed();
    renderCanvas();
    const before = Object.fromEntries(st().nodes.map((n) => [n.id, { ...n.position }]));
    drag(["F"], 100, 50);
    const movedBy = (id: string) => ({ x: pos(id).x - before[id].x, y: pos(id).y - before[id].y });
    for (const id of ["in", "kid", "G", "gin", "fold", "hid"]) expect([id, movedBy(id)]).toEqual([id, { x: 100, y: 50 }]);
    for (const id of ["out", "half", "outer", "hid2"]) expect([id, movedBy(id)]).toEqual([id, { x: 0, y: 0 }]);
    expect(history()).toBe(1); // the whole drag is one step
    act(() => st().undo());
    expect(pos("in")).toEqual(before.in);
  });

  it("⌥-drag moves just the frame", () => {
    loadFramed();
    renderCanvas();
    const before = Object.fromEntries(st().nodes.map((n) => [n.id, { ...n.position }]));
    drag(["F"], 100, 50, true);
    for (const n of st().nodes) expect([n.id, n.position]).toEqual([n.id, before[n.id]]);
  });

  it("a frame dragged with ideas chosen in it: those move once (React Flow moves them), the rest ride along", () => {
    loadFramed();
    st().setSelectedNodeIds(["F", "in"]);
    renderCanvas();
    const before = Object.fromEntries(st().nodes.map((n) => [n.id, { ...n.position }]));
    drag(["F", "in"], 100, 50);
    expect(pos("in")).toEqual(before.in); // left to React Flow
    expect(pos("kid")).toEqual({ x: before.kid.x + 100, y: before.kid.y + 50 });
    expect(pos("gin")).toEqual({ x: before.gin.x + 100, y: before.gin.y + 50 });
  });

  it("a locked idea in a moved frame keeps its place", () => {
    loadFramed();
    st().setLocked(["gin"], true);
    renderCanvas();
    const before = { ...pos("gin") };
    drag(["F"], 100, 50);
    expect(pos("gin")).toEqual(before);
    expect(pos("G")).toEqual({ x: 400, y: 300 });
  });

  it("dragging a frame over an idea doesn't mark it as where it would go; an idea does", async () => {
    loadFramed();
    renderCanvas();
    const frameNow = async (id: string, to: { x: number; y: number }) => {
      const n = shown(id);
      act(() => (flow().onNodeDragStart as Drag)({ altKey: false }, n, [n]));
      act(() => (flow().onNodeDrag as Drag)({ altKey: false }, { ...n, position: to }, [n]));
      await act(async () => void (await new Promise((r) => requestAnimationFrame(() => r(null)))));
      const target = st().dropTargetId;
      act(() => (flow().onNodeDragStop as Drag)({ altKey: false }, { ...n, position: to }, [n]));
      return target;
    };
    // Over `out` (700, 300 – 820, 340), by its corner and by its middle.
    expect(await frameNow("G", { x: 710, y: 310 })).toBeNull();
    expect(await frameNow("half", { x: 700, y: 300 })).toBe("out");
  });

  it("a frame dropped over an idea isn't put under it", () => {
    loadFramed();
    renderCanvas();
    const g = shown("G");
    act(() => (flow().onNodeDragStart as Drag)({ altKey: false }, g, [g]));
    act(() => st().setDropTarget("out"));
    act(() => (flow().onNodeDragStop as Drag)({ altKey: false }, g, [g]));
    expect(st().edges.some((e) => e.target === "G")).toBe(false);
    expect(toastMock).not.toHaveBeenCalled();
  });
});

describe("the frame itself", () => {
  function renderFlow() {
    const { nodes, edges } = st();
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={{ mindmapNode: MindmapNode }} />
        </div>
      </ReactFlowProvider>,
    );
  }
  const el = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-id="${id}"] [data-frame]`)!;
  const corners = (root: ParentNode, id: string) => root.querySelectorAll(`[data-id="${id}"] .react-flow__resize-control`).length;
  const lock = (root: ParentNode, id: string) => root.querySelector<HTMLButtonElement>(`[data-id="${id}"] [data-node-chrome="lock"]`);

  it("its title (Burmese marked as such); untitled reads “Frame”; no handles, + buttons or card", () => {
    load([frame("F", 0, 0, 600, 400, { label: "ပုဂံ Bagan" }), frame("E", 0, 500, 300, 200)]);
    const { container } = renderFlow();
    const title = el(container, "F").querySelector("span[lang], span.truncate")!;
    expect(title.textContent).toBe("ပုဂံ Bagan");
    expect(title.getAttribute("lang")).toBe("my");
    const untitled = el(container, "E").querySelector("span.truncate")!;
    expect(untitled.textContent).toBe("Frame");
    expect(untitled.className).toContain("italic");
    expect(container.querySelectorAll('[data-id="F"] .react-flow__handle')).toHaveLength(0);
    expect(container.querySelector('[data-id="F"] [data-node-chrome]')).toBeNull();
  });

  it("its tint, and the selection ring", () => {
    load([frame("F", 0, 0, 600, 400, { color: "#22c55e" }), frame("E", 0, 500, 300, 200)]);
    st().setSelectedNodeIds(["E"]);
    const { container } = renderFlow();
    expect(el(container, "F").style.backgroundColor).toBe("color-mix(in oklab, rgb(34, 197, 94) 10%, transparent)");
    expect(el(container, "F").style.borderColor).toBe("color-mix(in oklab, rgb(34, 197, 94) 55%, transparent)");
    expect(el(container, "F").className).not.toContain("bg-foreground");
    expect(el(container, "E").style.borderColor).toBe("var(--primary)");
    expect(el(container, "E").className).toContain("bg-foreground/[0.03]");
  });

  it("the title and the edges take the pointer; the rest lets it through to the canvas", () => {
    load([frame("F", 0, 0, 600, 400)]);
    const { container } = renderFlow();
    const live = el(container, "F").querySelectorAll(".pointer-events-auto");
    expect(live).toHaveLength(5); // four edge strips + the title
  });

  it("selected: four corners to resize by (within what a map stores), from one undo step", () => {
    load([frame("F", 0, 0, 600, 400), frame("E", 0, 500, 300, 200)]);
    st().setSelectedNodeIds(["F"]);
    const { container } = renderFlow();
    expect(corners(container, "F")).toBe(4);
    expect(corners(container, "E")).toBe(0);
    const control = container.querySelector<HTMLElement>('[data-id="F"] .react-flow__resize-control')!;
    expect(control.style.pointerEvents).toBe("all");
    const props = seen.resize.at(-1)!;
    expect([props.minWidth, props.minHeight, props.maxWidth, props.maxHeight]).toEqual([160, 96, 10_000, 10_000]);
    act(() => (props.onResizeStart as () => void)());
    expect(history()).toBe(1);
  });

  it("locked: no corners, and a lock that unlocks it; view-only: neither", () => {
    load([frame("F", 0, 0, 600, 400, { locked: true })]);
    st().setSelectedNodeIds(["F"]);
    const first = renderFlow();
    expect(corners(first.container, "F")).toBe(0);
    const button = lock(first.container, "F")!;
    expect(button.getAttribute("aria-label")).toBe("Locked — click to unlock");
    act(() => fireEvent.click(button));
    expect("locked" in at("F")!.data).toBe(false);
    cleanup();
    load([frame("F", 0, 0, 600, 400, { locked: true }), frame("U", 0, 500, 300, 200)], [], true);
    st().setSelectedNodeIds(["F", "U"]);
    const view = renderFlow();
    expect(corners(view.container, "F")).toBe(0);
    expect(corners(view.container, "U")).toBe(0); // not locked, but view-only
    expect(lock(view.container, "F")).toBeNull();
  });

  it("renaming: type, Enter — trimmed, one step to undo, the caret no longer waiting for a click", () => {
    load([frame("F", 0, 0, 600, 400)]);
    useEditorStore.setState({ selectedNodeIds: ["F"], selectedNodeId: "F", editingNodeId: "F" });
    setEditClickPoint({ x: 5, y: 5 }); // the double-click that opened it
    const { container } = renderFlow();
    const editor = el(container, "F").querySelector<HTMLElement>('[contenteditable="true"]')!;
    expect(editor.getAttribute("data-placeholder")).toBe("Frame");
    expect(document.activeElement).toBe(editor);
    expect(consumeEditClickPoint()).toBeNull(); // used up
    editor.textContent = "  ပုဂံ ခရီးစဉ်  ";
    fireEvent.blur(editor);
    expect(at("F")!.data.label).toBe("ပုဂံ ခရီးစဉ်");
    expect(st().editingNodeId).toBeNull();
    act(() => st().undo());
    expect(at("F")!.data.label).toBe("");
  });
});

describe("keyboard", () => {
  const press = (init: KeyboardEventInit) =>
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

  it("⌥⌘G (Ctrl+Alt+G) frames the selection — ⌥ turns G into ©", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    load([idea("a", 100, 100), idea("b", 300, 200)]);
    st().setSelectedNodeIds(["a", "b"]);
    press({ key: "©", code: "KeyG", metaKey: true, altKey: true });
    expect(st().nodes.filter(isFrame)).toHaveLength(1);
    expect(st().nodes[0].position).toEqual({ x: 68, y: 32 });
    press({ key: "g", code: "KeyG", ctrlKey: true, altKey: true });
    expect(st().nodes.filter(isFrame)).toHaveLength(2);
    // Not with Shift, not without ⌥, not on a view-only map.
    press({ key: "G", code: "KeyG", metaKey: true, altKey: true, shiftKey: true });
    press({ key: "g", code: "KeyG", altKey: true });
    press({ key: "g", code: "KeyG", metaKey: true });
    useEditorStore.setState({ readOnly: true });
    press({ key: "©", code: "KeyG", metaKey: true, altKey: true });
    expect(st().nodes.filter(isFrame)).toHaveLength(2);
  });

  it("Enter on a frame renames it; Tab adds nothing", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().setSelectedNodeIds(["F"]);
    press({ key: "Tab", code: "Tab" });
    expect(st().nodes).toHaveLength(3);
    press({ key: "Enter", code: "Enter" });
    expect(st().nodes).toHaveLength(3);
    expect(st().editingNodeId).toBe("F");
  });

  it("arrows go from idea to idea, past a frame — and out of a selected one", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    load([idea("a", 0, 0), frame("F", 150, -100, 200, 240), idea("b", 600, 0)]);
    st().setSelectedNodeIds(["a"]);
    press({ key: "ArrowRight", code: "ArrowRight" });
    expect(st().selectedNodeId).toBe("b");
    st().setSelectedNodeIds(["F"]);
    press({ key: "ArrowLeft", code: "ArrowLeft" });
    expect(st().selectedNodeId).toBe("a");
  });
});

describe("menus", () => {
  function ContextCanvas() {
    const ids = useEditorStore((s) => s.nodes).map((n) => n.id);
    return (
      <ReactFlowProvider>
        <CanvasContextMenu endpoint="/api/mindmaps/m1">
          <div className="react-flow__pane" data-testid="pane">
            {ids.map((id) => (
              <div key={id} className="react-flow__node" data-id={id} data-testid={`node-${id}`}>
                <span>{id}</span>
              </div>
            ))}
          </div>
        </CanvasContextMenu>
      </ReactFlowProvider>
    );
  }
  function rightClick(el: Element) {
    act(() => void el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })));
  }
  const items = () => screen.queryAllByRole("menuitem").map((i) => i.textContent?.replace(/\s+/g, " ").trim() ?? "");
  const pick = (name: RegExp) => act(() => fireEvent.click(screen.getByRole("menuitem", { name })));

  it("a frame's menu: rename, copy, its look, lock, delete — no branches, lines or layers", () => {
    render(<ContextCanvas />);
    rightClick(screen.getByTestId("node-F"));
    expect(screen.getByText("ပုဂံ Bagan")).toBeInTheDocument();
    const names = items();
    for (const want of ["Rename", "Cut", "Copy", "Duplicate", "Copy style", "Lock", "Delete frame"]) {
      expect([want, names.some((n) => n.startsWith(want))]).toEqual([want, true]);
    }
    // Paste style (its tint) yes; Paste (ideas under it) no.
    for (const not of ["Add child idea", "Add sibling", "Connect", "Bring to front", "Send to back", "Details", "Paste Ctrl+V"]) {
      expect([not, names.some((n) => n.startsWith(not))]).toEqual([not, false]);
    }
    pick(/Rename/);
    expect(st().editingNodeId).toBe("F");
  });

  it("Delete frame leaves its ideas; locked, it can only be unlocked, copied or renamed", () => {
    render(<ContextCanvas />);
    rightClick(screen.getByTestId("node-F"));
    pick(/Lock/);
    expect(at("F")!.data.locked).toBe(true);
    rightClick(screen.getByTestId("node-F"));
    const names = items();
    expect(names.some((n) => n.startsWith("Unlock"))).toBe(true);
    expect(names.some((n) => n.startsWith("Delete") || n.startsWith("Cut"))).toBe(false);
    pick(/Unlock/);
    rightClick(screen.getByTestId("node-F"));
    pick(/Delete frame/);
    expect(st().nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(toastMock).toHaveBeenLastCalledWith("Frame deleted — its ideas stay", expect.anything());
  });

  it("view-only: just its name and Copy", () => {
    load([frame("F", 0, 0, 600, 400)], [], true);
    render(<ContextCanvas />);
    rightClick(screen.getByTestId("node-F"));
    expect(screen.getByText("Frame")).toBeInTheDocument();
    expect(items().map((n) => n.split(" ")[0])).toEqual(["Copy"]);
  });

  // jsdom lays nothing out: give React Flow an 800 × 600 pane, viewport at rest.
  function PaneSize() {
    const api = useStoreApi();
    useEffect(() => api.setState({ width: 800, height: 600 }), [api]);
    return null;
  }
  function openInsert() {
    render(
      <ReactFlowProvider>
        <PaneSize />
        <InsertMenu endpoint="/api/mindmaps/m1/attachments" />
      </ReactFlowProvider>,
    );
    act(() => void fireEvent.keyDown(screen.getByRole("button", { name: "Insert" }), { key: "Enter" }));
  }

  it("Insert ▸ Frame: an empty frame when nothing is selected", () => {
    st().setSelectedNodeIds([]);
    openInsert();
    const item = screen.getByRole("menuitem", { name: /^Frame/ });
    expect(item.textContent).toContain("Ctrl+Alt+G");
    act(() => fireEvent.click(item));
    const added = st().nodes.filter(isFrame);
    expect(added).toHaveLength(2);
    expect([added[0].width, added[0].height]).toEqual([480, 320]);
    expect(added[0].position).toEqual({ x: 400 - 240, y: 300 - 160 }); // the middle of the view
  });

  it("Insert ▸ Frame around selection", () => {
    st().setSelectedNodeIds(["a", "b"]);
    openInsert();
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: /Frame around selection/ })));
    expect(st().nodes[0].position).toEqual({ x: 68, y: 32 });
  });
});

describe("what it is, and what it keeps", () => {
  it("named, read and styled as a frame", () => {
    expect(displayLabel(frame("f", 0, 0, 1, 1))).toBe("Frame");
    expect(displayLabel(frame("f", 0, 0, 1, 1, { label: " ပုဂံ \n Bagan " }))).toBe("ပုဂံ Bagan");
    expect(ideaAriaLabel({ label: "", frame: true })).toBe("Frame");
    expect(ideaAriaLabel({ label: "Bagan", frame: true, locked: true, collapsed: true })).toBe("Frame: Bagan, locked");
    expect(styleOf({ label: "", frame: true, color: "#22c55e", fontSize: 30, shape: "pill" })).toEqual({
      kind: "frame",
      values: { color: "#22c55e" },
    });
    expect(isFreeItem(frame("f", 0, 0, 1, 1))).toBe(true); // pasted where the pointer is, never under it
  });

  it("saved, exported and imported as it is", () => {
    const content = { nodes: [frame("F", -40, 10, 600, 400, { label: "ပုဂံ", color: "#22c55e" }), { ...idea("a", 0, 0), measured: undefined }], edges: [] };
    const stored = storedContentSchema.parse(content);
    expect(stored.nodes[0]).toMatchObject({ width: 600, height: 400, data: { frame: true, label: "ပုဂံ" } });
    const strict = mindmapContentSchema.parse(content);
    expect(strict.nodes[0].data.frame).toBe(true);
    const back = parseJsonImport(exportToJson("Trip", strict)).content;
    expect(back.nodes[0]).toMatchObject({ position: { x: -40, y: 10 }, width: 600, height: 400, data: { frame: true, color: "#22c55e" } });
    expect(mindmapContentSchema.safeParse({ nodes: [frame("F", 0, 0, 10, 10, { frame: "yes" as unknown as boolean })], edges: [] }).success).toBe(false);
  });

  it("a map from before frames reads exactly as it did", () => {
    const old = { nodes: [{ ...idea("a", 0, 0), measured: undefined }], edges: [] };
    const parsed = mindmapContentSchema.parse(old);
    expect("frame" in parsed.nodes[0].data).toBe(false);
    expect(getRootNodes(parsed.nodes as MindmapNodeType[], [])).toHaveLength(1);
  });
});
