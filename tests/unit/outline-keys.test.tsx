import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

import { OutlineView } from "@/components/editor/outline/outline-view";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { planOutdent, planReorder, previousSiblingId, visibleOutlineIds } from "@/lib/mindmap/outline-ops";
import { getChildIds, getParentId, getRootNodes } from "@/lib/mindmap/tree-utils";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x: number, y: number, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, data: { label, ...extra }, measured: { width: 120, height: 40 } };
}
function edge(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
const s = () => useEditorStore.getState();
const md = () => exportToMarkdown({ nodes: s().nodes, edges: s().edges });
const input = (label: string) => screen.getByDisplayValue(label) as HTMLInputElement;
const labelOf = (id: string) => s().nodes.find((n) => n.id === id)!.data.label;

//   r ─ a ─ a1
//     ├ b
//     └ c
const NODES = [
  node("r", "ပင်မ Root", 0, 0),
  node("a", "Grammar", 260, -100),
  node("a1", "Particles", 520, -100),
  node("b", "Essays", 260, 0),
  node("c", "Poems", 260, 100),
];
const EDGES = [edge("r", "a"), edge("a", "a1"), edge("r", "b"), edge("r", "c")];

function load(nodes = NODES, edges = EDGES) {
  s().loadMindmap({ id: "m1", title: "Outline", nodes, edges, updatedAt: new Date().toISOString() });
}

describe("outline operations", () => {
  it("rows follow the map order and skip collapsed branches", () => {
    expect(visibleOutlineIds(NODES, EDGES)).toEqual(["r", "a", "a1", "b", "c"]);
    const folded = NODES.map((n) => (n.id === "a" ? { ...n, data: { ...n.data, collapsed: true } } : n));
    expect(visibleOutlineIds(folded, EDGES)).toEqual(["r", "a", "b", "c"]);
  });

  it("the idea above at the same level is the Tab target", () => {
    expect(previousSiblingId(NODES, EDGES, "b")).toBe("a");
    expect(previousSiblingId(NODES, EDGES, "a")).toBeNull();
    expect(previousSiblingId(NODES, EDGES, "a1")).toBeNull();
  });

  it("outdent puts the idea right after its old parent, in order and below its branch", () => {
    const plan = planOutdent(NODES, EDGES, "a1")!;
    expect(getParentId(plan.edges, "a1")).toBe("r");
    expect(getChildIds(plan.edges, "r")).toEqual(["a", "a1", "b", "c"]);
    const at = (id: string) => plan.nodes.find((n) => n.id === id)!.position;
    expect(at("a1")).toEqual({ x: 260, y: -100 + 40 + 24 }); // under Grammar, lined up with it
    expect(at("b").y).toBeGreaterThanOrEqual(at("a1").y + 40); // Essays made room
    expect(planOutdent(NODES, EDGES, "r")).toBeNull();
  });

  it("reorder swaps the order and the two branches' places", () => {
    const plan = planReorder(NODES, EDGES, "b", "up")!;
    expect(getChildIds(plan.edges, "r")).toEqual(["b", "a", "c"]);
    const at = (id: string) => plan.nodes.find((n) => n.id === id)!.position;
    expect(at("b").y).toBe(-100); // Essays now where Grammar's branch began
    expect(at("a").y).toBeGreaterThan(at("b").y);
    expect(at("a1").y).toBe(at("a").y); // Particles travelled with Grammar
    expect(at("c")).toEqual({ x: 260, y: 100 });
    expect(planReorder(NODES, EDGES, "a", "up")).toBeNull();
    expect(planReorder(NODES, EDGES, "c", "down")).toBeNull();
  });
});

describe("outline keys", () => {
  beforeEach(() => load());
  afterEach(() => cleanup());

  it("Enter adds the next idea right after this one and puts the caret in it", () => {
    render(<OutlineView />);
    fireEvent.focus(input("Essays"));
    fireEvent.keyDown(input("Essays"), { key: "Enter" });
    const kids = getChildIds(s().edges, "r");
    expect(kids).toHaveLength(4);
    const added = kids[2];
    expect(labelOf(added)).toBe("");
    expect(document.activeElement).toBe(screen.getByDisplayValue(""));
    expect(s().editingNodeId).toBeNull();
  });

  it("Enter keeps what was typed first (its own undo step)", () => {
    render(<OutlineView />);
    const box = input("Poems");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "ကဗျာ Poems" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(labelOf("c")).toBe("ကဗျာ Poems");
    expect(useHistoryStore.getState().past).toHaveLength(2);
  });

  it("Tab makes it the last child of the idea above; Shift+Tab brings it back after its parent", () => {
    render(<OutlineView />);
    fireEvent.focus(input("Essays"));
    fireEvent.keyDown(input("Essays"), { key: "Tab" });
    expect(getParentId(s().edges, "b")).toBe("a");
    expect(getChildIds(s().edges, "a")).toEqual(["a1", "b"]);
    expect(document.activeElement).toBe(input("Essays"));
    fireEvent.keyDown(input("Essays"), { key: "Tab", shiftKey: true });
    expect(getParentId(s().edges, "b")).toBe("r");
    expect(getChildIds(s().edges, "r")).toEqual(["a", "b", "c"]);
    expect(document.activeElement).toBe(input("Essays"));
    expect(md()).toBe(["- ပင်မ Root", "  - Grammar", "    - Particles", "  - Essays", "  - Poems"].join("\n"));
  });

  it("Tab under a collapsed idea opens it, so the row stays in view", () => {
    load(NODES.map((n) => (n.id === "a" ? { ...n, data: { ...n.data, collapsed: true } } : n)));
    render(<OutlineView />);
    fireEvent.focus(input("Essays"));
    fireEvent.keyDown(input("Essays"), { key: "Tab" });
    expect(s().nodes.find((n) => n.id === "a")!.data.collapsed).toBe(false);
    expect(document.activeElement).toBe(input("Essays"));
  });

  it("Tab on the first idea at its level, or Shift+Tab on a main idea, does nothing", () => {
    render(<OutlineView />);
    fireEvent.keyDown(input("Grammar"), { key: "Tab" });
    fireEvent.keyDown(input("ပင်မ Root"), { key: "Tab", shiftKey: true });
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it("Alt+Up / Alt+Down reorder; the caret stays on the moved idea", () => {
    render(<OutlineView />);
    fireEvent.focus(input("Poems"));
    fireEvent.keyDown(input("Poems"), { key: "ArrowUp", altKey: true });
    expect(getChildIds(s().edges, "r")).toEqual(["a", "c", "b"]);
    expect(document.activeElement).toBe(input("Poems"));
    fireEvent.keyDown(input("Poems"), { key: "ArrowDown", altKey: true });
    expect(getChildIds(s().edges, "r")).toEqual(["a", "b", "c"]);
  });

  it("Backspace on an empty row deletes just that idea, moves its children up, caret to the row above", () => {
    load(
      [...NODES, node("e", "", 520, 0), node("e1", "Essay 1", 780, 0)],
      [...EDGES, edge("b", "e"), edge("e", "e1")],
    );
    render(<OutlineView />);
    const empty = screen.getByDisplayValue("");
    fireEvent.focus(empty);
    fireEvent.keyDown(empty, { key: "Backspace" });
    expect(s().nodes.some((n) => n.id === "e")).toBe(false);
    expect(getParentId(s().edges, "e1")).toBe("b");
    expect(document.activeElement).toBe(input("Essays"));
    // Not on a row with text.
    fireEvent.keyDown(input("Essays"), { key: "Backspace" });
    expect(labelOf("b")).toBe("Essays");
  });

  it("Backspace on an empty locked row: it stays, and so does the caret (3-1)", () => {
    const empty = { ...node("e", "", 520, 0), data: { label: "", locked: true } };
    load([...NODES, empty], [...EDGES, edge("b", "e")]);
    render(<OutlineView />);
    const row = screen.getByDisplayValue("");
    row.focus();
    fireEvent.keyDown(row, { key: "Backspace" });
    expect(s().nodes.some((n) => n.id === "e")).toBe(true);
    expect(document.activeElement).toBe(row);
  });

  it("Up/Down move between rows; Cmd/Ctrl+Z undoes the map's last change", () => {
    render(<OutlineView />);
    fireEvent.focus(input("Essays"));
    fireEvent.keyDown(input("Essays"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(input("Particles"));
    fireEvent.keyDown(input("Particles"), { key: "Tab", shiftKey: true });
    expect(getParentId(s().edges, "a1")).toBe("r");
    fireEvent.keyDown(input("Particles"), { key: "z", metaKey: true });
    expect(getParentId(s().edges, "a1")).toBe("a");
  });

  it("keys typed while an input method is composing are left alone", () => {
    render(<OutlineView />);
    fireEvent.keyDown(input("Essays"), { key: "Enter", isComposing: true, keyCode: 229 });
    expect(getChildIds(s().edges, "r")).toHaveLength(3);
  });

  it("an empty map offers “Add your first idea”", () => {
    load([], []);
    render(<OutlineView />);
    act(() => fireEvent.click(screen.getByRole("button", { name: /add your first idea/i })));
    expect(getRootNodes(s().nodes, s().edges)).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByPlaceholderText("Empty idea"));
  });
});
