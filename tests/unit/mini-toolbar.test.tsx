import { describe, it, expect, afterEach, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { SelectionMiniToolbar } from "@/components/editor/nodes/node-mini-toolbar";
import {
  miniToolbarVisible,
  nodeKind,
  toolbarItemsFor,
  type NodeKind,
} from "@/components/editor/nodes/mini-toolbar-items";
import { shouldIgnoreShortcut } from "@/components/editor/keyboard/shortcut-scope";
import { effectiveFontSize, labelFontSize } from "@/lib/mindmap/node-style";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapNode as MindmapNodeType } from "@/types/mindmap";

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

afterEach(cleanup);

const node = (id: string, data: Partial<MindmapNodeType["data"]> = {}, extra: Partial<MindmapNodeType> = {}): MindmapNodeType => ({
  id,
  type: "mindmapNode",
  position: { x: 100, y: 300 },
  measured: { width: 150, height: 44 },
  data: { label: id, ...data },
  ...extra,
});

function load(nodes: MindmapNodeType[], selected: string[], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.setState({ readOnly, selectedNodeIds: selected, selectedNodeId: selected[0] ?? null });
}

function renderCanvas() {
  const { nodes } = useEditorStore.getState();
  return render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={nodes} edges={[]} nodeTypes={{ mindmapNode: MindmapNode }}>
          <SelectionMiniToolbar />
        </ReactFlow>
      </div>
    </ReactFlowProvider>,
  );
}

const toolbar = () => screen.queryByRole("toolbar", { name: "Idea tools" });
const names = (el: HTMLElement) => within(el).getAllByRole("button").map((b) => b.getAttribute("aria-label"));

describe("what the mini-toolbar offers (toolbarItemsFor)", () => {
  const table: Record<NodeKind, [string[], string[]]> = {
    card: [["color", "textSize", "shape", "icon"], ["addChild", "addSibling", "connect", "focus", "detach", "fitToText", "details", "delete"]],
    sticky: [["color", "textSize"], ["addChild", "addSibling", "connect", "focus", "detach", "details", "delete"]],
    text: [["textColor", "textSize"], ["lineColor", "addChild", "addSibling", "connect", "focus", "detach", "fitToText", "details", "delete"]],
    image: [["lineColor", "details"], ["addChild", "addSibling", "connect", "focus", "detach", "delete"]],
    file: [["lineColor", "details"], ["addChild", "addSibling", "connect", "focus", "detach", "delete"]],
    // 3-3: a frame is a region — its tint and Delete; renamed from its title.
    frame: [["color"], ["delete"]],
  };
  for (const [kind, [items, more]] of Object.entries(table)) {
    it(`${kind}`, () => expect(toolbarItemsFor(kind as NodeKind)).toEqual({ items, more }));
  }

  it("every kind of idea can still add, focus, open details and delete (all the old pill's actions)", () => {
    for (const kind of (Object.keys(table) as NodeKind[]).filter((k) => k !== "frame")) {
      const all = new Set<string>([...toolbarItemsFor(kind).items, ...toolbarItemsFor(kind).more]);
      for (const a of ["addChild", "addSibling", "focus", "details", "delete"]) expect(all.has(a)).toBe(true);
      // and a way to set the node's own colour (fill, or its lines)
      expect(all.has("color") || all.has("lineColor")).toBe(true);
    }
  });

  it("kinds", () => {
    expect(nodeKind({})).toBe("card");
    expect(nodeKind({ sticky: true })).toBe("sticky");
    expect(nodeKind({ textOnly: true })).toBe("text");
    expect(nodeKind({ imageOnly: true })).toBe("image");
    expect(nodeKind({ fileOnly: true })).toBe("file");
    // A frame is a frame whatever else it says (3-3).
    expect(nodeKind({ frame: true })).toBe("frame");
    expect(nodeKind({ frame: true, sticky: true, imageOnly: true })).toBe("frame");
  });

  it("visible for exactly one settled selection", () => {
    const base = { readOnly: false, selectedCount: 1, dragging: false, connecting: false, hidden: false };
    expect(miniToolbarVisible(base)).toBe(true);
    expect(miniToolbarVisible({ ...base, readOnly: true })).toBe(false);
    expect(miniToolbarVisible({ ...base, selectedCount: 2 })).toBe(false);
    expect(miniToolbarVisible({ ...base, selectedCount: 0 })).toBe(false);
    expect(miniToolbarVisible({ ...base, dragging: true })).toBe(false);
    expect(miniToolbarVisible({ ...base, connecting: true })).toBe(false);
    expect(miniToolbarVisible({ ...base, hidden: true })).toBe(false);
  });
});

describe("the size a label is drawn at (effectiveFontSize)", () => {
  it("preset sizes, explicit size, resized box, note fit, polygon fit", () => {
    expect(effectiveFontSize({ data: { label: "x" } })).toBe(14);
    expect(effectiveFontSize({ data: { label: "x", size: "large" } })).toBe(18);
    expect(labelFontSize({ data: { label: "x" } })).toBeUndefined();
    expect(effectiveFontSize({ data: { label: "x", fontSize: 22 }, width: 300, height: 300 })).toBe(22);
    expect(effectiveFontSize({ data: { label: "Important", sticky: true }, width: 180, height: 180 })).toBe(27);
    expect(effectiveFontSize({ data: { label: "x" } }, { fitted: 31 })).toBe(31);
    expect(effectiveFontSize({ data: { label: "x", fontSize: 12 } }, { fitted: 31 })).toBe(12);
  });
});

describe("updateNodeStyle", () => {
  beforeEach(() => {
    load([node("a", { color: "#6366f1" })], []);
    useHistoryStore.getState().reset();
  });

  it("several fields are one undo step", () => {
    useEditorStore.getState().updateNodeStyle("a", { color: "#ef4444", fontSize: 20, textColor: "#10b981" });
    const d = useEditorStore.getState().nodes[0].data;
    expect([d.color, d.fontSize, d.textColor]).toEqual(["#ef4444", 20, "#10b981"]);
    useEditorStore.getState().undo();
    const back = useEditorStore.getState().nodes[0].data;
    expect([back.color, back.fontSize, back.textColor]).toEqual(["#6366f1", undefined, undefined]);
  });

  it("no change → no undo step, nothing to save", () => {
    const rev = useEditorStore.getState().revision;
    useEditorStore.getState().updateNodeStyle("a", { color: "#6366f1" });
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useEditorStore.getState().revision).toBe(rev);
  });

  it("ignores keys that aren't style, and does nothing read-only", () => {
    useEditorStore.getState().updateNodeStyle("a", { label: "hacked" } as never);
    expect(useEditorStore.getState().nodes[0].data.label).toBe("a");
    useEditorStore.setState({ readOnly: true });
    useEditorStore.getState().updateNodeStyle("a", { color: "#ef4444" });
    expect(useEditorStore.getState().nodes[0].data.color).toBe("#6366f1");
  });
});

describe("SelectionMiniToolbar", () => {
  it("a card shows colour, Aa (real size), shape, icon and …", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    expect(names(toolbar()!)).toEqual([
      "Change color",
      "Text size: Auto · 14",
      "Change shape",
      "Change icon",
      "More actions",
    ]);
  });

  it("a sticky note: colour, Aa, …", () => {
    load([node("s", { sticky: true, color: "#fff3a3", label: "Important" }, { width: 180, height: 180 })], ["s"]);
    renderCanvas();
    expect(names(toolbar()!)).toEqual(["Change color", "Text size: Auto · 27", "More actions"]);
  });

  it("a text box: text colour, Aa, …; images and files: line colour, Details, …", () => {
    load([node("t", { textOnly: true })], ["t"]);
    renderCanvas();
    expect(names(toolbar()!)).toEqual(["Change text color", "Text size: Auto · 14", "More actions"]);
    cleanup();
    load([node("i", { imageOnly: true })], ["i"]);
    renderCanvas();
    expect(names(toolbar()!)).toEqual(["Change line color", "Details", "More actions"]);
  });

  it("nothing for several selected ideas, for no selection, or for guests", () => {
    load([node("a"), node("b")], ["a", "b"]);
    renderCanvas();
    expect(toolbar()).toBeNull();
    cleanup();
    load([node("a")], []);
    renderCanvas();
    expect(toolbar()).toBeNull();
    cleanup();
    load([node("a")], ["a"], true);
    renderCanvas();
    expect(toolbar()).toBeNull();
  });

  it("steps aside in connect mode, so it can't cover the idea you want to click", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    expect(toolbar()).not.toBeNull();
    act(() => {
      useEditorStore.getState().startConnecting("a");
    });
    expect(toolbar()).toBeNull();
    act(() => useEditorStore.getState().cancelConnecting());
    expect(toolbar()).not.toBeNull();
  });

  it("… Connect to… starts connect mode from that idea", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    });
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: /Connect to…/ })));
    expect(useEditorStore.getState().connectFromId).toBe("a");
  });

  it("the first + on a 40px auto label goes to 42, not 16", () => {
    load([node("s", { sticky: true, color: "#fff3a3", label: "Ship it" }, { width: 180, height: 180 })], ["s"]);
    renderCanvas();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Text size: Auto · 40" })));
    act(() => fireEvent.click(screen.getByRole("button", { name: "Increase text size" })));
    expect(useEditorStore.getState().nodes[0].data.fontSize).toBe(42);
  });

  it("takes a typed size, clamped to 10–160", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Text size: Auto · 14" })));
    const input = screen.getByRole("spinbutton", { name: "Text size in pixels" });
    act(() => {
      fireEvent.change(input, { target: { value: "23" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(useEditorStore.getState().nodes[0].data.fontSize).toBe(23);
    act(() => {
      fireEvent.change(input, { target: { value: "999" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(useEditorStore.getState().nodes[0].data.fontSize).toBe(160);
    expect(screen.getByRole("button", { name: "Text size: 160" })).toBeTruthy();
  });

  it("text colour recolours a text box's text; Default clears it", () => {
    load([node("t", { textOnly: true })], ["t"]);
    renderCanvas();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Change text color" })));
    expect(screen.getByRole("radiogroup", { name: "Text color" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Default" }).getAttribute("aria-checked")).toBe("true");
    act(() => fireEvent.click(screen.getByRole("radio", { name: "Red" })));
    expect(useEditorStore.getState().nodes[0].data.textColor).toBe("#ef4444");
    cleanup();
    load(useEditorStore.getState().nodes, ["t"]);
    const again = renderCanvas().container;
    expect(again.querySelector<HTMLElement>('[data-id="t"] > div')!.style.color).toBe("rgb(239, 68, 68)");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Change text color" })));
    act(() => fireEvent.click(screen.getByRole("radio", { name: "Default" })));
    expect(useEditorStore.getState().nodes[0].data.textColor).toBeUndefined();
  });

  it("… has the structural actions; a text box's line colour lives there", () => {
    load([node("t", { textOnly: true, color: "#6366f1" })], ["t"]);
    renderCanvas();
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    });
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent?.replace(/(Tab|Enter|Del|L)$/, "").trim());
    expect(items).toEqual(["Line color", "Add child", "Add sibling", "Connect to…", "Focus on branch", "Details", "Delete"]);
    act(() => {
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Line color" }), { key: "ArrowRight" });
    });
    expect(screen.getByRole("menuitemradio", { name: "Indigo" }).getAttribute("aria-checked")).toBe("true");
    act(() => fireEvent.click(screen.getByRole("menuitemradio", { name: "Teal" })));
    expect(useEditorStore.getState().nodes[0].data.color).toBe("#14b8a6");
  });

  it("… Add child adds a child", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    });
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: /Add child/ })));
    expect(useEditorStore.getState().edges.some((e) => e.source === "a")).toBe(true);
  });

  it("canvas keys (Delete…) pressed inside it never reach the canvas", () => {
    load([node("a")], ["a"]);
    renderCanvas();
    const button = screen.getByRole("button", { name: "Change color" });
    const e = new KeyboardEvent("keydown", { key: "Delete", bubbles: true });
    Object.defineProperty(e, "target", { value: button });
    expect(shouldIgnoreShortcut(e)).toBe(true);
  });

  it("Alt+F10 moves focus into it; arrows move along it; Esc goes back to the idea", () => {
    load([node("a")], ["a"]);
    const { container } = renderCanvas();
    act(() => {
      fireEvent.keyDown(window, { key: "F10", altKey: true });
    });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Change color");
    act(() => {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Text size: Auto · 14");
    act(() => {
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    });
    expect(document.activeElement).toBe(container.querySelector('.react-flow__node[data-id="a"]'));
  });
});
