import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { render, cleanup, act, fireEvent } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapEdge, MindmapNode as MindmapNodeType } from "@/types/mindmap";

beforeAll(() => {
  // React Flow measures nodes with ResizeObserver and reads the viewport transform
  // through DOMMatrixReadOnly — neither exists in jsdom.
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

const nodeTypes = { mindmapNode: MindmapNode };

type Kind = "card" | "text" | "sticky" | "image" | "file";
const KIND_DATA: Record<Kind, Partial<MindmapNodeType["data"]>> = {
  card: {},
  text: { textOnly: true },
  sticky: { sticky: true },
  image: { imageOnly: true },
  file: { fileOnly: true },
};

function node(id: string, x: number, y: number, data: Partial<MindmapNodeType["data"]> = {}): MindmapNodeType {
  return { id, type: "mindmapNode", position: { x, y }, measured: { width: 150, height: 44 }, data: { label: id, ...data } };
}
const edge = (source: string, target: string): MindmapEdge => ({ id: `${source}-${target}`, type: "mindmapEdge", source, target });

function load(nodes: MindmapNodeType[], edges: MindmapEdge[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges, updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.setState({ readOnly });
}

function renderCanvas() {
  const { nodes, edges } = useEditorStore.getState();
  return render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} />
      </div>
    </ReactFlowProvider>,
  );
}

const addButtons = (root: ParentNode, id: string) =>
  [...root.querySelectorAll(`[data-id="${id}"] [data-node-chrome="add"]`)].map((b) => b.getAttribute("aria-label"));

describe("node chrome", () => {
  beforeEach(() => useEditorStore.setState({ selectedNodeIds: [], selectedNodeId: null, editingNodeId: null }));

  it.each(Object.keys(KIND_DATA) as Kind[])("%s: selected shows its '+' set and (i); nothing to add while read-only", (kind) => {
    load([node("n", 0, 0, KIND_DATA[kind])]);
    useEditorStore.setState({ selectedNodeIds: ["n"], selectedNodeId: "n" });
    const view = renderCanvas();
    const expected = ["Add idea above", "Add idea below", "Add idea to the left", "Add idea to the right"];
    expect(addButtons(view.container, "n")).toEqual(expected);
    expect(view.container.querySelector('[data-id="n"] [data-node-chrome="info"]')).not.toBeNull();
    cleanup();

    load([node("n", 0, 0, KIND_DATA[kind])], [], true);
    useEditorStore.setState({ selectedNodeIds: ["n"], selectedNodeId: "n" });
    const readOnlyView = renderCanvas();
    expect(addButtons(readOnlyView.container, "n")).toEqual([]);
  });

  it("every '+' and the (i) are editing chrome, left out of exported pictures", () => {
    load([node("n", 0, 0)]);
    useEditorStore.setState({ selectedNodeIds: ["n"], selectedNodeId: "n" });
    const view = renderCanvas();
    const chrome = [...view.container.querySelectorAll('[data-id="n"] [data-node-chrome="add"], [data-id="n"] [data-node-chrome="info"]')];
    expect(chrome).toHaveLength(5);
    for (const el of chrome) expect(el.hasAttribute("data-export-hide"), el.getAttribute("aria-label")!).toBe(true);
  });

  it("an unselected node mounts no '+' until hovered, then a 60% preview; editing hides it", () => {
    load([node("n", 0, 0)]);
    const view = renderCanvas();
    expect(addButtons(view.container, "n")).toEqual([]);

    const card = view.container.querySelector('[data-id="n"] .group')!;
    act(() => {
      fireEvent.pointerEnter(card);
    });
    const preview = view.container.querySelectorAll('[data-id="n"] [data-node-chrome="add"]');
    expect(preview).toHaveLength(4);
    expect(preview[0].className).toContain("opacity-60");

    act(() => useEditorStore.setState({ selectedNodeIds: ["n"], selectedNodeId: "n", editingNodeId: "n" }));
    expect(addButtons(view.container, "n")).toEqual([]);
  });

  it("only one node shows the hover preview at a time", () => {
    load([node("a", 0, 0), node("b", 0, 200)]);
    const view = renderCanvas();
    act(() => {
      fireEvent.pointerEnter(view.container.querySelector('[data-id="a"] .group')!);
      fireEvent.pointerLeave(view.container.querySelector('[data-id="a"] .group')!);
      fireEvent.pointerEnter(view.container.querySelector('[data-id="b"] .group')!);
    });
    expect(addButtons(view.container, "a")).toEqual([]);
    expect(addButtons(view.container, "b")).toHaveLength(4);
  });

  it("the chevron sits on the knot: left for a left branch, right for a right one, bottom for top-to-bottom", () => {
    load(
      [node("root", 0, 0), node("L", -300, 0), node("Lc", -600, 0), node("R", 300, 0), node("Rc", 600, 0)],
      [edge("root", "L"), edge("L", "Lc"), edge("root", "R"), edge("R", "Rc")],
    );
    let view = renderCanvas();
    const knot = (id: string) => view.container.querySelector(`[data-id="${id}"] [data-node-chrome="collapse"]`)?.getAttribute("data-knot");
    expect(knot("L")).toBe("left");
    expect(knot("R")).toBe("right");
    expect(knot("root")).toBe("right"); // two-sided root: one chevron, reading side
    expect(knot("Lc")).toBeUndefined(); // no children, no chevron
    cleanup();

    load([node("root", 0, 0, { layout: "TB" }), node("a", -100, 260), node("b", 100, 260)], [edge("root", "a"), edge("root", "b")]);
    view = renderCanvas();
    expect(knot("root")).toBe("down");
  });

  it("any kind with children gets the chevron, and the '+' on the knot side moves out past it", () => {
    load([node("s", 0, 0, { sticky: true }), node("c", 300, 0)], [edge("s", "c")]);
    useEditorStore.setState({ selectedNodeIds: ["s"], selectedNodeId: "s" });
    const view = renderCanvas();
    expect(view.container.querySelector('[data-id="s"] [data-node-chrome="collapse"]')?.getAttribute("data-knot")).toBe("right");
    const right = view.container.querySelector('[data-id="s"] [aria-label="Add idea to the right"]')!;
    const left = view.container.querySelector('[data-id="s"] [aria-label="Add idea to the left"]')!;
    expect(right.className).toContain("-right-11");
    expect(left.className).toContain("-left-9");
  });
});

describe("placement: the '+' that points back at the node's own parent", () => {
  it("puts the child directly below the node (height + 24), never on the grandparent", () => {
    load([node("root", 0, 0), node("R", 300, 0)], [edge("root", "R")]);
    const first = useEditorStore.getState().addDirectionalNode("R", "left")!;
    const second = useEditorStore.getState().addDirectionalNode("R", "left")!;
    const pos = (id: string) => useEditorStore.getState().nodes.find((n) => n.id === id)!.position;
    expect(pos(first)).toEqual({ x: 300, y: 44 + 24 });
    expect(pos(second)).toEqual({ x: 300, y: 44 + 24 + 70 });
  });

  it("the side facing away from the parent, and any side of a root, still step sideways", () => {
    load([node("root", 0, 0), node("R", 300, 0)], [edge("root", "R")]);
    const outward = useEditorStore.getState().addDirectionalNode("R", "right")!;
    const fromRoot = useEditorStore.getState().addDirectionalNode("root", "left")!;
    const pos = (id: string) => useEditorStore.getState().nodes.find((n) => n.id === id)!.position;
    expect(pos(outward).x).toBeGreaterThan(300);
    expect(pos(fromRoot).x).toBeLessThan(0);
  });
});

describe("the '+' are connection handles that still add on click", () => {
  beforeEach(() => {
    load([node("a", 0, 0), node("b", 400, 0)]);
    useEditorStore.setState({ selectedNodeIds: ["a"], selectedNodeId: "a" });
  });

  it("each '+' is a source handle (plus-<side>) that can start but not end a connection, exposed as a button", () => {
    const view = renderCanvas();
    const handles = [...view.container.querySelectorAll('[data-id="a"] [data-node-chrome="add"]')];
    expect(handles.map((h) => h.getAttribute("data-handleid")).sort()).toEqual([
      "plus-down",
      "plus-left",
      "plus-right",
      "plus-up",
    ]);
    for (const h of handles) {
      expect(h.classList.contains("react-flow__handle")).toBe(true);
      expect(h.classList.contains("source")).toBe(true);
      expect(h.classList.contains("connectableend")).toBe(false);
      expect(h.getAttribute("role")).toBe("button");
      expect(h.getAttribute("tabindex")).toBe("0");
    }
  });

  it("a click adds the child (and doesn't start React Flow's click-to-connect)", () => {
    const view = renderCanvas();
    const right = view.container.querySelector('[data-id="a"] [aria-label="Add idea to the right"]')!;
    act(() => {
      fireEvent.click(right);
    });
    const { nodes, edges } = useEditorStore.getState();
    expect(nodes).toHaveLength(3);
    const child = nodes.find((n) => !["a", "b"].includes(n.id))!;
    expect(edges.find((e) => e.target === child.id)).toMatchObject({ source: "a" });
    expect(edges.find((e) => e.target === child.id)?.data?.kind).not.toBe("link");
  });

  it("Enter or Space on a focused '+' adds too", () => {
    const view = renderCanvas();
    const below = view.container.querySelector<HTMLElement>('[data-id="a"] [aria-label="Add idea below"]')!;
    act(() => {
      fireEvent.keyDown(below, { key: "Enter" });
    });
    expect(useEditorStore.getState().nodes).toHaveLength(3);
  });
});

describe("sticky notes (W1.12)", () => {
  beforeEach(() => useEditorStore.setState({ selectedNodeIds: [], selectedNodeId: null, editingNodeId: null }));

  const sticky = (label: string, extra: Partial<MindmapNodeType> = {}): MindmapNodeType => ({
    ...node("s", 0, 0, { sticky: true, color: "#fff3a3", label }),
    width: 180,
    height: 180,
    ...extra,
  });
  const body = (root: ParentNode) => root.querySelector<HTMLElement>('[data-id="s"] > div')!;

  it("a short phrase is centred, bold, and sized to fit (not the old 40px)", () => {
    load([sticky("Important")]);
    const { container } = renderCanvas();
    const b = body(container);
    expect(b.className).toMatch(/\bgrid\b/);
    expect(b.className).toMatch(/place-items-center/);
    expect(b.className).toMatch(/font-semibold/);
    expect(b.style.fontSize).toBe("27px");
    expect(b.querySelector("span.block")!.className).toMatch(/text-center/);
  });

  it("a long or multi-line note is left-aligned", () => {
    load([sticky("First line\nsecond line")]);
    const { container } = renderCanvas();
    expect(body(container).querySelector("span.block")!.className).toMatch(/text-left/);
  });

  it("an explicit text size still wins", () => {
    load([sticky("Important", { data: { label: "Important", sticky: true, color: "#fff3a3", fontSize: 18 } })]);
    const { container } = renderCanvas();
    expect(body(container).style.fontSize).toBe("18px");
  });

  it("lifts off the canvas: note elevation, plus two corner shadows behind it", () => {
    load([sticky("Lift")]);
    const { container } = renderCanvas();
    const b = body(container);
    expect(b.style.boxShadow).toBe("var(--elev-note)");
    const corners = b.querySelectorAll(':scope > span[aria-hidden="true"]');
    expect(corners).toHaveLength(2);
    for (const c of corners) expect(c.className).toMatch(/-z-10/);
  });

  it("when selected, the selection ring comes first and the lift still shows", () => {
    load([sticky("Lift")]);
    useEditorStore.setState({ selectedNodeIds: ["s"], selectedNodeId: "s" });
    const { container } = renderCanvas();
    // jsdom drops a box-shadow list it can't parse, so check the source order on
    // the rendered style attribute instead.
    const style = body(container).getAttribute("style") ?? "";
    expect(style).toMatch(/box-shadow: 0 0 0 2px var\(--card\), 0 0 0 4px #fff3a3, var\(--elev-note\)/);
  });

  it("an old note (no size, palette colour) keeps its fill and preset text", () => {
    load([node("s", 0, 0, { sticky: true, color: "#10b981", label: "Old" })]);
    const { container } = renderCanvas();
    const b = body(container);
    expect(b.style.backgroundColor).toBe("rgb(16, 185, 129)");
    expect(b.style.fontSize).toBe("");
    // Dark text on emerald now (W1.11's contrast pick).
    expect(b.style.color).toBe("rgb(31, 41, 55)");
  });

  it("while editing, pressing the empty paper keeps editing and puts the caret at the end", () => {
    load([sticky("Hello")]);
    useEditorStore.setState({ selectedNodeIds: ["s"], selectedNodeId: "s", editingNodeId: "s" });
    const { container } = renderCanvas();
    const b = body(container);
    const editor = b.querySelector<HTMLElement>('[contenteditable="true"]')!;
    editor.focus();
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    // React Flow's drag reads event.view.document; jsdom won't take its own window
    // proxy as `view` in the constructor, so attach it directly.
    Object.defineProperty(down, "view", { value: window });
    act(() => {
      b.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(editor);
    const sel = window.getSelection()!;
    expect(sel.isCollapsed).toBe(true);
    const end = document.createRange();
    end.selectNodeContents(editor);
    end.collapse(false);
    expect(sel.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, end)).toBe(0);
  });
});

describe("one selection language (W1.15)", () => {
  const root = (c: ParentNode, id: string) => c.querySelector<HTMLElement>(`[data-id="${id}"] > div`)!;

  it("a selected text box shows the 2px primary outline; unselected, none", () => {
    load([node("t", 0, 0, { textOnly: true }), node("u", 300, 0, { textOnly: true })]);
    useEditorStore.setState({ selectedNodeIds: ["t"], selectedNodeId: "t" });
    const { container } = renderCanvas();
    expect(root(container, "t").className).toMatch(/\boutline-2\b.*\boutline-offset-2\b.*\boutline-primary\b/);
    expect(root(container, "u").className).not.toMatch(/outline-/);
  });

  it("cards keep their own selection border (no extra outline)", () => {
    load([node("a", 0, 0)]);
    useEditorStore.setState({ selectedNodeIds: ["a"], selectedNodeId: "a" });
    const { container } = renderCanvas();
    expect(root(container, "a").className).not.toMatch(/outline-primary/);
  });

  it("resizing stays corner-only and invisible; corners carry the classes that give diagonal cursors", () => {
    load([node("t", 0, 0, { textOnly: true })]);
    useEditorStore.setState({ selectedNodeIds: ["t"], selectedNodeId: "t" });
    const { container } = renderCanvas();
    const corners = [...container.querySelectorAll<HTMLElement>('[data-id="t"] .react-flow__resize-control')];
    expect(corners.map((c) => ["top", "bottom"].find((v) => c.classList.contains(v)) + "-" + ["left", "right"].find((v) => c.classList.contains(v))).sort()).toEqual([
      "bottom-left",
      "bottom-right",
      "top-left",
      "top-right",
    ]);
    expect(corners.every((c) => c.style.opacity === "0")).toBe(true);
  });
});
