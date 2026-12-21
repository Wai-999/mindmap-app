import { describe, it, expect, beforeEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { changedNodeIds, keepCurrentCollapse } from "@/lib/mindmap/history-diff";
import { revealCenter } from "@/lib/mindmap/reveal";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x = 0, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y: 0 }, data: { label, ...extra } };
}
function edge(source: string, target: string, kind?: "link"): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, ...(kind ? { data: { kind } } : {}) };
}

function load(nodes: MindmapNode[], edges: MindmapEdge[], title = "ကျောင်းစာ Plan") {
  useEditorStore.getState().loadMindmap({ id: "m1", title, nodes, edges, updatedAt: new Date().toISOString() });
}
const labels = () => useEditorStore.getState().nodes.map((n) => n.data.label);
const s = () => useEditorStore.getState();

describe("renames are undoable", () => {
  beforeEach(() => load([node("r", "Root"), node("a", "A")], [edge("r", "a")]));

  it("one rename = one undo step; redo renames again", () => {
    s().setTitle("ကျောင်းစာ Plan v2");
    s().updateNodeLabel("a", "A2");
    s().undo();
    expect(labels()).toEqual(["Root", "A"]);
    expect(s().title).toBe("ကျောင်းစာ Plan v2");
    s().undo();
    expect(s().title).toBe("ကျောင်းစာ Plan");
    s().redo();
    expect(s().title).toBe("ကျောင်းစာ Plan v2");
  });

  it("setting the same title adds nothing; a recovery title is not an undo step", () => {
    s().setTitle("ကျောင်းစာ Plan");
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(s().dirty).toBe(false);
    s().setTitle("Recovered", { undoable: false });
    expect(s().title).toBe("Recovered");
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it("a version restore with a title is a single undo step", () => {
    s().replaceContent([node("r", "Old root")], [], "Old title");
    expect(s().title).toBe("Old title");
    s().undo();
    expect(labels()).toEqual(["Root", "A"]);
    expect(s().title).toBe("ကျောင်းစာ Plan");
  });
});

describe("undo/redo show what changed", () => {
  beforeEach(() => load([node("r", "Root"), node("a", "A", 100), node("b", "B", 200)], [edge("r", "a"), edge("r", "b")]));

  it("selects the idea whose text came back", () => {
    s().updateNodeLabel("b", "B edited");
    s().selectNode("r");
    s().undo();
    expect(s().selectedNodeIds).toEqual(["b"]);
    expect(s().selectedNodeId).toBe("b");
    expect(s().revealRequest?.ids).toEqual(["b"]);
  });

  it("selects a deleted idea that undo brought back, and asks the canvas to reveal it each time", () => {
    s().deleteNodeAndSubtree("a");
    s().undo();
    expect(s().selectedNodeIds).toEqual(["a"]);
    const first = s().revealRequest!.seq;
    s().redo(); // "a" is gone again: nothing of it survives to select
    expect(s().selectedNodeIds).toEqual([]);
    s().undo();
    expect(s().revealRequest!.seq).toBeGreaterThan(first);
  });

  it("keeps branches open or closed as the user has them now", () => {
    s().updateNodeLabel("a", "A edited");
    s().toggleCollapsed("r"); // not an edit: after this, undo must not re-open "r"
    s().undo();
    expect(s().nodes.find((n) => n.id === "r")!.data.collapsed).toBe(true);
    expect(labels()).toEqual(["Root", "A", "B"]);
    // "a" is hidden inside the collapsed branch, so its visible top is selected.
    expect(s().selectedNodeIds).toEqual(["r"]);
  });
});

describe("updateNodeTask", () => {
  it("re-picking the same task adds no undo step and no save", () => {
    load([node("r", "Root", 0, { task: { done: false, priority: "high" } })], []);
    s().updateNodeTask("r", { priority: "high", done: false });
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(s().dirty).toBe(false);
    s().updateNodeTask("r", { done: true, priority: "high" });
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });
});

describe("changedNodeIds / keepCurrentCollapse", () => {
  it("counts moves, new ideas and changed connections, but not collapse", () => {
    const before = { nodes: [node("r", "R"), node("a", "A"), node("b", "B"), node("c", "C")], edges: [edge("r", "a"), edge("a", "c")] };
    const after = {
      nodes: [node("r", "R", 0, { collapsed: true }), node("a", "A", 50), node("b", "B"), node("c", "C"), node("d", "D")],
      edges: [edge("r", "a"), edge("b", "c"), edge("a", "b", "link")],
    };
    // a moved (hidden under collapsed r, so shown as r); c's parent changed (the child
    // end, c — under b, which is open); a↔b link (both ends: a→r, b); d is new.
    expect(changedNodeIds(before, after)).toEqual(["r", "b", "c", "d"]);
  });

  it("keepCurrentCollapse removes the flag when it isn't set now", () => {
    const restored = [node("r", "R", 0, { collapsed: true })];
    const [r] = keepCurrentCollapse(restored, [node("r", "R")]);
    expect("collapsed" in r.data).toBe(false);
  });
});

describe("revealCenter", () => {
  const screen = { width: 1000, height: 800 };
  it("stays put when any changed idea is on screen", () => {
    expect(revealCenter([{ x: 100, y: 100, width: 50, height: 20 }, { x: 5000, y: 0, width: 50, height: 20 }], { x: 0, y: 0, zoom: 1 }, screen)).toBeNull();
  });
  it("centres on the changed ideas when all are off screen (zoom-aware)", () => {
    expect(revealCenter([{ x: 3000, y: 0, width: 100, height: 40 }, { x: 3200, y: 200, width: 100, height: 40 }], { x: 0, y: 0, zoom: 2 }, screen)).toEqual({ x: 3150, y: 120 });
  });
  it("glides when the idea only peeks in at the edge", () => {
    expect(revealCenter([{ x: 980, y: 100, width: 100, height: 40 }], { x: 0, y: 0, zoom: 1 }, screen)).toEqual({ x: 1030, y: 120 });
  });
  it("treats an idea under the details panel as off screen and centres it in the space left", () => {
    // Canvas 1000 wide, panel covers the right 320: ideas are visible up to x=680.
    const underPanel = { x: 700, y: 100, width: 100, height: 40 };
    expect(revealCenter([underPanel], { x: 0, y: 0, zoom: 1 }, screen)).toBeNull();
    expect(revealCenter([underPanel], { x: 0, y: 0, zoom: 1 }, screen, { right: 320 })).toEqual({ x: 750 + 160, y: 120 });
    // Zoom 2: the 320 screen pixels are 160 flow units, so the shift is 80.
    expect(revealCenter([{ x: 400, y: 0, width: 20, height: 20 }], { x: 0, y: 0, zoom: 2 }, screen, { right: 320 })).toEqual({ x: 410 + 80, y: 10 });
    // Fully beside the panel: stays put.
    expect(revealCenter([{ x: 500, y: 100, width: 100, height: 40 }], { x: 0, y: 0, zoom: 1 }, screen, { right: 320 })).toBeNull();
  });
  it("does nothing without boxes or a measured canvas", () => {
    expect(revealCenter([], { x: 0, y: 0, zoom: 1 }, screen)).toBeNull();
  });

  it("an idea under the find bar along the top is centred in the space below it", () => {
    const underBar = { x: 100, y: 10, width: 100, height: 40 };
    expect(revealCenter([underBar], { x: 0, y: 0, zoom: 1 }, screen)).toBeNull();
    expect(revealCenter([underBar], { x: 0, y: 0, zoom: 1 }, screen, { top: 60 })).toEqual({ x: 150, y: 30 - 30 });
    // Zoom-aware, and the bottom edge stays where it was.
    expect(revealCenter([{ x: 0, y: 20, width: 20, height: 20 }], { x: 0, y: 0, zoom: 2 }, screen, { top: 60 })).toEqual({ x: 10, y: 30 - 15 });
    expect(revealCenter([{ x: 0, y: 100, width: 20, height: 20 }], { x: 0, y: 0, zoom: 1 }, screen, { top: 60 })).toBeNull();
    const nearBottom = { x: 0, y: screen.height - 40, width: 20, height: 40 };
    expect(revealCenter([nearBottom], { x: 0, y: 0, zoom: 1 }, screen, { top: 60 })).toBeNull();
    expect(revealCenter([{ x: 0, y: 0, width: 1, height: 1 }], { x: 0, y: 0, zoom: 1 }, { width: 0, height: 0 })).toBeNull();
  });
});
