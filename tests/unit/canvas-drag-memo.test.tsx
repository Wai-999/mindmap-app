import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// 2b-19: during a drag only positions change — the canvas keeps what folding hides and
// the very same lines array for React Flow; the overview map keeps one colour function.
// React Flow is the real one, with its (and the MiniMap's) props noted on the way in.
const seen = vi.hoisted(() => ({ flow: [] as Record<string, unknown>[], mini: [] as Record<string, unknown>[] }));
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
  };
});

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
afterEach(() => {
  cleanup();
  seen.flow = [];
  seen.mini = [];
});

const node = (id: string, data: Partial<MindmapNode["data"]> = {}, x = 0): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x, y: 0 },
  data: { label: id, ...data },
});
const branch = (source: string, target: string): MindmapEdge => ({ id: `${source}-${target}`, type: "mindmapEdge", source, target });

const flow = () => seen.flow.at(-1)!;
const ids = (list: unknown) => (list as { id: string }[]).map((x) => x.id);

function renderCanvas() {
  // ခရီး → Budget (folded) → Hotel; ခရီး → Visa
  useEditorStore.getState().loadMindmap({
    id: "m1",
    title: "t",
    nodes: [node("ခရီး", { color: "#22c55e" }), node("Budget", { collapsed: true }), node("Hotel"), node("Visa")],
    edges: [branch("ခရီး", "Budget"), branch("Budget", "Hotel"), branch("ခရီး", "Visa")],
    updatedAt: new Date().toISOString(),
  });
  render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <MindmapCanvas endpoint="/api/mindmaps/m1" />
      </div>
    </ReactFlowProvider>,
  );
}

describe("what a screen reader hears (2b-20)", () => {
  it("each idea on the canvas is an “idea” with its own label", () => {
    renderCanvas();
    const at = (id: string) => document.querySelector(`.react-flow__node[data-id="${id}"]`)!;
    expect(at("ခရီး").getAttribute("aria-label")).toBe("ခရီး");
    expect(at("Budget").getAttribute("aria-label")).toBe("Budget, folded");
    expect(at("Visa").getAttribute("aria-roledescription")).toBe("idea");
  });

  it("moving one idea hands React Flow the same objects for the others", () => {
    renderCanvas();
    const before = flow().nodes as MindmapNode[];
    moveVisa(300);
    const after = flow().nodes as MindmapNode[];
    const byId = (list: MindmapNode[], id: string) => list.find((n) => n.id === id);
    expect(byId(after, "ခရီး")).toBe(byId(before, "ခရီး"));
    expect(byId(after, "Visa")).not.toBe(byId(before, "Visa"));
    expect(byId(after, "Visa")!.ariaLabel).toBe("Visa");
  });
});

const moveVisa = (x: number) =>
  act(() => {
    const s = useEditorStore.getState();
    useEditorStore.setState({ nodes: s.nodes.map((n) => (n.id === "Visa" ? { ...n, position: { x, y: 0 } } : n)) });
  });

describe("the canvas through a drag", () => {
  it("hides what's folded; a move keeps the same lines array, and the move shows", () => {
    renderCanvas();
    expect(ids(flow().nodes)).toEqual(["ခရီး", "Budget", "Visa"]);
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "ခရီး-Visa"]);
    const lines = flow().edges;
    const before = seen.flow.length;

    moveVisa(120);
    moveVisa(240);
    expect(seen.flow.length).toBeGreaterThan(before); // it did render the moves
    expect(flow().edges).toBe(lines);
    const visa = (flow().nodes as MindmapNode[]).find((n) => n.id === "Visa")!;
    expect(visa.position.x).toBe(240);
    expect(ids(flow().nodes)).toEqual(["ခရီး", "Budget", "Visa"]);
  });

  it("unfolding shows the branch again; folding hides it", () => {
    renderCanvas();
    act(() => useEditorStore.getState().toggleCollapsed("Budget"));
    expect(ids(flow().nodes)).toEqual(["ခရီး", "Budget", "Hotel", "Visa"]);
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "Budget-Hotel", "ခရီး-Visa"]);
    act(() => useEditorStore.getState().toggleCollapsed("Budget"));
    expect(ids(flow().nodes)).toEqual(["ခရီး", "Budget", "Visa"]);
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "ခရီး-Visa"]);
  });

  it("a new line under a folded idea is hidden at once; a new visible line shows", () => {
    renderCanvas();
    act(() => {
      const s = useEditorStore.getState();
      useEditorStore.setState({ nodes: [...s.nodes, node("Taxi"), node("Food")], edges: [...s.edges, branch("Hotel", "Taxi"), branch("Visa", "Food")] });
    });
    expect(ids(flow().nodes)).toEqual(["ခရီး", "Budget", "Visa", "Food"]);
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "ခရီး-Visa", "Visa-Food"]);
  });

  it("a link from inside a folded branch to a visible idea is hidden with the branch", () => {
    renderCanvas();
    act(() => {
      const s = useEditorStore.getState();
      const toVisa: MindmapEdge = { id: "l-hotel-visa", type: "mindmapEdge", source: "Hotel", target: "Visa", data: { kind: "link" } };
      const fromVisa: MindmapEdge = { id: "l-visa-hotel", type: "mindmapEdge", source: "Visa", target: "Hotel", data: { kind: "link" } };
      useEditorStore.setState({ edges: [...s.edges, toVisa, fromVisa] });
    });
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "ခရီး-Visa"]);
    act(() => useEditorStore.getState().toggleCollapsed("Budget"));
    expect(ids(flow().edges)).toEqual(["ခရီး-Budget", "Budget-Hotel", "ခရီး-Visa", "l-hotel-visa", "l-visa-hotel"]);
  });

  it("a branch line saved before handles existed gets the right/left handles", () => {
    renderCanvas();
    const first = (flow().edges as MindmapEdge[])[0];
    expect([first.sourceHandle, first.targetHandle]).toEqual(["right", "left"]);
  });

  it("the overview map keeps one colour function, which reads each idea's colour", () => {
    renderCanvas();
    const colour = seen.mini.at(-1)!.nodeColor as (n: MindmapNode) => string;
    moveVisa(50);
    act(() => useEditorStore.getState().toggleCollapsed("Budget"));
    expect(seen.mini.length).toBeGreaterThan(1);
    expect(seen.mini.every((p) => p.nodeColor === colour)).toBe(true);
    expect(colour(node("x", { color: "#22c55e" }))).toBe("#22c55e");
    expect(colour(node("y"))).toBe("#94a3b8");
  });
});
