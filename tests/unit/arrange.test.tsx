import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { alignPositions, distributePositions, withBranches } from "@/lib/mindmap/arrange";
import { SNAP_GRID, setSnapToGrid, useSnapToGrid } from "@/components/editor/use-snap-to-grid";
import { LayoutMenu } from "@/components/editor/toolbar/layout-menu";
import { FloatingToolbar } from "@/components/editor/toolbar/floating-toolbar";
import { CanvasContextMenu } from "@/components/editor/canvas-context-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";

// The dock's Import dialog opens a new map with Next's router.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

// An idea at (x, y), measured at w × h.
function box(id: string, x: number, y: number, w = 100, h = 40, data: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, measured: { width: w, height: h }, data: { label: id, ...data } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function link(source: string, target: string): MindmapEdge {
  return { id: `l_${source}_${target}`, type: "mindmapEdge", source, target, data: { kind: "link" } } as MindmapEdge;
}
function load(nodes: MindmapNode[], edges: MindmapEdge[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "t", nodes, edges, updatedAt: new Date().toISOString(), readOnly });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();
const at = (id: string) => st().nodes.find((n) => n.id === id)!.position;

afterEach(() => {
  cleanup();
  localStorage.clear();
  act(() => setSnapToGrid(false));
  vi.restoreAllMocks();
});

describe("lining up (rules)", () => {
  // a 100×40 at (0,0); b 200×80 at (300,100); c 60×20 at (120,400).
  const nodes = () => [box("a", 0, 0), box("b", 300, 100, 200, 80), box("c", 120, 400, 60, 20)];
  const ids = ["a", "b", "c"];

  it("left, center, right: to the box around them, sizes counted", () => {
    expect(alignPositions(nodes(), ids, "left")).toEqual({ b: { x: 0, y: 100 }, c: { x: 0, y: 400 } });
    // The box runs 0–500: centre 250.
    expect(alignPositions(nodes(), ids, "center")).toEqual({
      a: { x: 200, y: 0 },
      b: { x: 150, y: 100 },
      c: { x: 220, y: 400 },
    });
    expect(alignPositions(nodes(), ids, "right")).toEqual({ a: { x: 400, y: 0 }, c: { x: 440, y: 400 } });
  });

  it("top, middle, bottom: the same, up and down", () => {
    expect(alignPositions(nodes(), ids, "top")).toEqual({ b: { x: 300, y: 0 }, c: { x: 120, y: 0 } });
    // The box runs 0–420: middle 210.
    expect(alignPositions(nodes(), ids, "middle")).toEqual({
      a: { x: 0, y: 190 },
      b: { x: 300, y: 170 },
      c: { x: 120, y: 200 },
    });
    expect(alignPositions(nodes(), ids, "bottom")).toEqual({ a: { x: 0, y: 380 }, b: { x: 300, y: 340 } });
  });

  it("only the given ideas; ideas already in line stay out; one idea alone does nothing", () => {
    expect(alignPositions(nodes(), ["a", "b"], "left")).toEqual({ b: { x: 0, y: 100 } });
    expect(alignPositions([box("a", 5, 0), box("b", 5, 90)], ["a", "b"], "left")).toEqual({});
    expect(alignPositions(nodes(), ["a"], "left")).toEqual({});
    expect(alignPositions(nodes(), ["a", "gone"], "left")).toEqual({});
  });

  it("an idea not measured yet counts at its usual size", () => {
    const unmeasured: MindmapNode = { id: "u", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "u", textOnly: true } };
    // A text box is 120 wide by default: right edges line up at 300.
    expect(alignPositions([unmeasured, box("b", 200, 0)], ["u", "b"], "right")).toEqual({ u: { x: 180, y: 0 } });
  });
});

describe("spacing evenly (rules)", () => {
  it("equal gaps between them, in their order across — the two outer ones stay", () => {
    // a 0–100, b 150–200, c 500–600: 250 wide in 600 → gaps of 175.
    const nodes = [box("c", 500, 0), box("a", 0, 10), box("b", 150, 20, 50)];
    expect(distributePositions(nodes, ["c", "a", "b"], "horizontal")).toEqual({ b: { x: 275, y: 20 } });
  });

  it("vertically, by the middles' order, different heights counted", () => {
    // Middles: a 20, c 210, b 330 → a, c, b. a 0–40, b 300–360: 180 tall in 360 → gaps of 90.
    const nodes = [box("a", 0, 0), box("b", 9, 300, 100, 60), box("c", 3, 170, 100, 80)];
    expect(distributePositions(nodes, ["a", "b", "c"], "vertical")).toEqual({ c: { x: 3, y: 130 } });
  });

  it("ideas wider than the room between the ends overlap evenly", () => {
    // a 0–100, b 50–150, c 100–200: 300 wide in 200 → gaps of −50.
    const nodes = [box("a", 0, 0), box("b", 70, 0), box("c", 100, 0)];
    expect(distributePositions(nodes, ["a", "b", "c"], "horizontal")).toEqual({ b: { x: 50, y: 0 } });
  });

  it("a wide idea counts by its middle, not its start", () => {
    // a 0–300 (middle 150) starts first, but b 100–120 (middle 110) is first by middle:
    // b and c stay; 420 wide in 600 → gaps of 90 → a at 210.
    const nodes = [box("a", 0, 0, 300), box("b", 100, 0, 20), box("c", 600, 0)];
    expect(distributePositions(nodes, ["a", "b", "c"], "horizontal")).toEqual({ a: { x: 210, y: 0 } });
  });

  it("spacing evenly twice: the second time nothing moves, even with odd sizes", () => {
    let nodes = [box("a", 13, 0, 103.3), box("b", 250, 0, 87.7), box("c", 420, 0, 121.9), box("d", 777, 0, 64.2)];
    const once = distributePositions(nodes, ["a", "b", "c", "d"], "horizontal");
    nodes = nodes.map((n) => (once[n.id] ? { ...n, position: once[n.id] } : n));
    expect(distributePositions(nodes, ["a", "b", "c", "d"], "horizontal")).toEqual({});
  });

  it("needs three; already even does nothing", () => {
    expect(distributePositions([box("a", 0, 0), box("b", 500, 0)], ["a", "b"], "horizontal")).toEqual({});
    const even = [box("a", 0, 0), box("b", 200, 0), box("c", 400, 0), box("d", 600, 0)];
    expect(distributePositions(even, ["a", "b", "c", "d"], "horizontal")).toEqual({});
  });
});

describe("a moved idea's branch goes with it (rules)", () => {
  // p → q → r and p → s; x is only linked to p.
  const nodes = () => [box("p", 0, 0), box("q", 200, 0), box("r", 400, 0), box("s", 200, 100), box("x", 0, 300)];
  const edges = () => [branch("p", "q"), branch("q", "r"), branch("p", "s"), link("p", "x")];

  it("by the same amount, all the way down — not along a link", () => {
    const out = withBranches(nodes(), edges(), ["p", "x"], { p: { x: 10, y: 50 } });
    expect(out).toEqual({ p: { x: 10, y: 50 }, q: { x: 210, y: 50 }, r: { x: 410, y: 50 }, s: { x: 210, y: 150 } });
  });

  it("an idea that was itself arranged keeps its own place, and takes its own branch", () => {
    const out = withBranches(nodes(), edges(), ["p", "q"], { p: { x: 10, y: 0 }, q: { x: 200, y: 70 } });
    expect(out).toEqual({ p: { x: 10, y: 0 }, q: { x: 200, y: 70 }, r: { x: 400, y: 70 }, s: { x: 210, y: 100 } });
    // q arranged but not moved: it stops p's move from reaching it and r.
    expect(withBranches(nodes(), edges(), ["p", "q"], { p: { x: 10, y: 0 } })).toEqual({ p: { x: 10, y: 0 }, s: { x: 210, y: 100 } });
  });

  it("a broken map with a loop below the moved idea still finishes", () => {
    const nodes = [box("a", 0, 0), box("b", 100, 0), box("c", 200, 0)];
    const out = withBranches(nodes, [branch("a", "b"), branch("b", "c"), branch("c", "b")], ["a"], { a: { x: 5, y: 0 } });
    expect(out).toEqual({ a: { x: 5, y: 0 }, b: { x: 105, y: 0 }, c: { x: 205, y: 0 } });
  });
});

describe("Arrange (store)", () => {
  // Two main ideas with branches and a sticky, all selected.
  beforeEach(() => {
    load(
      [box("p", 0, 0), box("p1", 200, 0), box("q", 50, 200), box("q1", 250, 200), box("n", 300, 400, 180, 180, { sticky: true })],
      [branch("p", "p1"), branch("q", "q1")],
    );
    st().setSelectedNodeIds(["p", "q", "n"]);
  });

  it("one undo step: the ideas line up, their branches come along, ⌘Z puts all back", () => {
    expect(st().alignSelected("left")).toBe(true);
    expect([at("p"), at("p1"), at("q"), at("q1"), at("n")]).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 0, y: 200 },
      { x: 200, y: 200 },
      { x: 0, y: 400 },
    ]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(st().dirty).toBe(true);
    act(() => st().undo());
    expect([at("q"), at("q1"), at("n")]).toEqual([{ x: 50, y: 200 }, { x: 250, y: 200 }, { x: 300, y: 400 }]);
  });

  it("spacing evenly: one undo step too; already even does nothing", () => {
    load(
      [box("p", 0, 0), box("p1", 200, 0), box("q", 50, 230), box("q1", 250, 230), box("n", 300, 400, 180, 180, { sticky: true })],
      [branch("p", "p1"), branch("q", "q1")],
    );
    st().setSelectedNodeIds(["p", "q", "n"]);
    // Middles down: p, q, n. p 0–40, n 400–580: 260 tall in 580 → gaps of 160 → q at 200.
    expect(st().distributeSelected("vertical")).toBe(true);
    expect([at("q"), at("q1")]).toEqual([{ x: 50, y: 200 }, { x: 250, y: 200 }]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(st().distributeSelected("vertical")).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("nothing to move: false, no undo step, nothing to save", () => {
    st().setSelectedNodeIds(["p", "q"]);
    expect(st().alignSelected("top")).toBe(true);
    useHistoryStore.getState().reset();
    useEditorStore.setState({ dirty: false });
    expect(st().alignSelected("top")).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(st().dirty).toBe(false);
    expect(st().distributeSelected("horizontal")).toBe(false); // only two
  });

  it("ideas hidden in a closed branch neither count nor move on their own", () => {
    act(() => st().toggleCollapsed("q"));
    st().setSelectedNodeIds(["p", "q1", "n"]); // q1 is hidden
    expect(st().alignSelected("right")).toBe(true);
    // p and n line up at n's right edge (480); q1 stays.
    expect(at("p")).toEqual({ x: 380, y: 0 });
    expect(at("n")).toEqual({ x: 300, y: 400 });
    expect(at("q1")).toEqual({ x: 250, y: 200 });
  });

  it("not on a view-only map", () => {
    load([box("a", 0, 0), box("b", 50, 50)], [], true);
    st().setSelectedNodeIds(["a", "b"]);
    expect(st().alignSelected("left")).toBe(false);
    expect(at("b")).toEqual({ x: 50, y: 50 });
  });
});

describe("Snap to grid (this device)", () => {
  it("off at first; on and off again, kept on this device; every user of it follows", () => {
    const one = renderHook(() => useSnapToGrid());
    const two = renderHook(() => useSnapToGrid());
    expect(one.result.current).toBe(false);
    act(() => setSnapToGrid(true));
    expect([one.result.current, two.result.current]).toEqual([true, true]);
    expect(localStorage.getItem("mindmap:snap-to-grid")).toBe("1");
    act(() => setSnapToGrid(false));
    expect(one.result.current).toBe(false);
    expect(localStorage.getItem("mindmap:snap-to-grid")).toBeNull();
  });

  it("follows another window of the app", () => {
    const { result } = renderHook(() => useSnapToGrid());
    localStorage.setItem("mindmap:snap-to-grid", "1");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "mindmap:snap-to-grid", newValue: "1" })));
    expect(result.current).toBe(true);
  });

  it("blocked storage: still works until the page closes", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useSnapToGrid());
    act(() => setSnapToGrid(true));
    expect(result.current).toBe(true);
  });

  it("the grid is the canvas's dot spacing", () => {
    expect(SNAP_GRID).toEqual([20, 20]);
  });

  it("a checkbox in the Tidy menu", () => {
    load([box("a", 0, 0)]);
    render(
      <ReactFlowProvider>
        <LayoutMenu />
      </ReactFlowProvider>,
    );
    const open = () => act(() => fireEvent.keyDown(screen.getByRole("button", { name: "Tidy layout" }), { key: "Enter" }));
    open();
    const snap = () => screen.getByRole("menuitemcheckbox", { name: "Snap to grid" });
    expect(snap().getAttribute("aria-checked")).toBe("false");
    act(() => fireEvent.click(snap()));
    expect(localStorage.getItem("mindmap:snap-to-grid")).toBe("1");
    open();
    expect(snap().getAttribute("aria-checked")).toBe("true");
    act(() => fireEvent.click(snap()));
    expect(localStorage.getItem("mindmap:snap-to-grid")).toBeNull();
  });
});

describe("Arrange in the dock", () => {
  function renderDock() {
    return render(
      <ReactFlowProvider>
        <TooltipProvider>
          <FloatingToolbar endpoint="/api/mindmaps/m1" />
        </TooltipProvider>
      </ReactFlowProvider>,
    );
  }
  const open = () => act(() => fireEvent.keyDown(screen.getByRole("button", { name: "Arrange" }), { key: "Enter" }));
  const item = (name: string) => screen.getByRole("menuitem", { name });

  it("only with two or more selected; spacing evenly needs three", () => {
    load([box("a", 0, 0), box("b", 50, 100), box("c", 300, 200)]);
    st().setSelectedNodeIds(["a"]);
    renderDock();
    expect(screen.queryByRole("button", { name: "Arrange" })).toBeNull();
    act(() => st().setSelectedNodeIds(["a", "b"]));
    open();
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent?.trim())).toEqual([
      "Align left",
      "Align center",
      "Align right",
      "Align top",
      "Align middle",
      "Align bottom",
      "Distribute horizontally",
      "Distribute vertically",
    ]);
    expect(item("Align left").hasAttribute("data-disabled")).toBe(false);
    expect(item("Distribute horizontally").hasAttribute("data-disabled")).toBe(true);
    act(() => fireEvent.click(item("Align top")));
    expect(at("b")).toEqual({ x: 50, y: 0 });
    act(() => st().setSelectedNodeIds(["a", "b", "c"]));
    open();
    expect(item("Distribute vertically").hasAttribute("data-disabled")).toBe(false);
  });

  it("an idea hidden in a closed branch isn't counted", () => {
    load([box("p", 0, 0), box("h", 200, 0), box("b", 50, 100), box("c", 300, 200)], [branch("p", "h")]);
    act(() => st().toggleCollapsed("p"));
    st().setSelectedNodeIds(["h", "b", "c"]);
    renderDock();
    open();
    expect(item("Align left").hasAttribute("data-disabled")).toBe(false);
    expect(item("Distribute horizontally").hasAttribute("data-disabled")).toBe(true);
  });

  it("each choice does what it says", () => {
    // Every choice moves something here, and no two give the same result.
    const map = () => [box("a", 0, 0), box("b", 130, 90, 50, 30), box("c", 400, 300, 100, 60)];
    const where = () => Object.fromEntries(st().nodes.map((n) => [n.id, n.position]));
    const choices: [string, () => boolean][] = [
      ["Align left", () => st().alignSelected("left")],
      ["Align center", () => st().alignSelected("center")],
      ["Align right", () => st().alignSelected("right")],
      ["Align top", () => st().alignSelected("top")],
      ["Align middle", () => st().alignSelected("middle")],
      ["Align bottom", () => st().alignSelected("bottom")],
      ["Distribute horizontally", () => st().distributeSelected("horizontal")],
      ["Distribute vertically", () => st().distributeSelected("vertical")],
    ];
    load(map());
    st().setSelectedNodeIds(["a", "b", "c"]);
    renderDock();
    const results = new Set<string>();
    for (const [label, direct] of choices) {
      act(() => load(map()));
      act(() => st().setSelectedNodeIds(["a", "b", "c"]));
      open();
      act(() => fireEvent.click(item(label)));
      const viaMenu = where();
      act(() => load(map()));
      st().setSelectedNodeIds(["a", "b", "c"]);
      expect(direct()).toBe(true);
      expect(viaMenu).toEqual(where());
      results.add(JSON.stringify(viaMenu));
    }
    expect(results.size).toBe(choices.length);
  });
});

describe("Arrange in the selection's right-click menu", () => {
  function Canvas() {
    const ids = useEditorStore((s) => s.nodes).map((n) => n.id);
    return (
      <ReactFlowProvider>
        <CanvasContextMenu endpoint="/api/mindmaps/m1">
          <div className="react-flow__pane">
            {ids.map((id) => (
              <div key={id} className="react-flow__node" data-id={id} data-testid={`node-${id}`} />
            ))}
          </div>
        </CanvasContextMenu>
      </ReactFlowProvider>
    );
  }
  const rightClick = (el: Element) =>
    act(() => void el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })));

  it("Arrange ▸ with the same choices; picking one lines them up", () => {
    load([box("a", 0, 0), box("b", 70, 100)]);
    st().setSelectedNodeIds(["a", "b"]);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Arrange" })));
    expect(screen.getByRole("menuitem", { name: "Distribute vertically" }).hasAttribute("data-disabled")).toBe(true);
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Align left" })));
    expect(at("b")).toEqual({ x: 0, y: 100 });
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("not on a view-only map", () => {
    load([box("a", 0, 0), box("b", 70, 100)], [], true);
    st().setSelectedNodeIds(["a", "b"]);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(screen.queryByRole("menuitem", { name: "Arrange" })).toBeNull();
  });
});
