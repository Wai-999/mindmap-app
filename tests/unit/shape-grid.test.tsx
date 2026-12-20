import { describe, it, expect, afterEach, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

import { NodeShapePicker } from "@/components/editor/nodes/node-shape-picker";
import { InsertMenu } from "@/components/editor/toolbar/insert-menu";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { SHAPE_META } from "@/lib/mindmap/shapes";
import { useEditorStore } from "@/store/editor-store";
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

const LABELS = SHAPE_META.map((m) => m.label);
const idea = (id: string, data: Partial<MindmapNodeType["data"]> = {}): MindmapNodeType => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});
const load = (nodes: MindmapNodeType[]) =>
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });

describe("Change shape (W1.13 shape grid)", () => {
  const openPicker = () => {
    render(<NodeShapePicker nodeId="a" />);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Change shape" }));
    });
  };

  it("shows the 3×3 grid of filled previews, the current shape pressed", () => {
    load([idea("a", { shape: "diamond" })]);
    openPicker();
    const tiles = LABELS.map((name) => screen.getByRole("button", { name }));
    expect(tiles).toHaveLength(9);
    expect(tiles.map((t) => t.getAttribute("aria-pressed"))).toEqual(LABELS.map((l) => String(l === "Diamond")));
    expect(tiles[0].querySelector("svg")!.getAttribute("class")).toMatch(/fill-current/);
  });

  it("picking Circle makes it an ellipse; picking Rounded clears the shape", () => {
    load([idea("a")]);
    openPicker();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Circle" })));
    expect(useEditorStore.getState().nodes[0].data.shape).toBe("ellipse");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Rounded" })));
    expect(useEditorStore.getState().nodes[0].data.shape).toBeUndefined();
  });

  it("a shape from a newer version shows as Rounded, and is kept until another is picked", () => {
    load([idea("a", { shape: "star" as never })]);
    openPicker();
    expect(screen.getByRole("button", { name: "Rounded" }).getAttribute("aria-pressed")).toBe("true");
    expect(useEditorStore.getState().nodes[0].data.shape).toBe("star");
  });
});

describe("Insert ▸ Shapes (W1.13)", () => {
  beforeEach(() => load([idea("root")]));

  function openShapes() {
    render(
      <ReactFlowProvider>
        <InsertMenu endpoint="/api/mindmaps/m/attachments" />
      </ReactFlowProvider>,
    );
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Insert" }), { key: "Enter" });
    });
    act(() => {
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Shapes" }), { key: "ArrowRight" });
    });
  }

  it("is a submenu of the same 9 tiles, as menu items", () => {
    openShapes();
    expect(LABELS.every((name) => screen.getByRole("menuitem", { name }))).toBe(true);
  });

  it("Circle adds a standalone ellipse, ready to type", () => {
    openShapes();
    act(() => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Circle" }));
    });
    const state = useEditorStore.getState();
    const added = state.nodes.find((n) => n.id !== "root")!;
    expect(added.data.shape).toBe("ellipse");
    expect(state.editingNodeId).toBe(added.id);
  });
});

describe("rendering shapes (W1.13)", () => {
  const renderOne = (data: Partial<MindmapNodeType["data"]>) => {
    load([{ ...idea("a", data), measured: { width: 170, height: 170 } }]);
    const { nodes } = useEditorStore.getState();
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={[]} nodeTypes={{ mindmapNode: MindmapNode }} />
        </div>
      </ReactFlowProvider>,
    ).container;
  };

  it("a circle is drawn as an <ellipse> in a square 170px box", () => {
    const c = renderOne({ shape: "ellipse" });
    expect(c.querySelector('[data-id="a"] svg ellipse')).not.toBeNull();
    expect(c.querySelector('[data-id="a"] svg polygon')).toBeNull();
    const box = c.querySelector<HTMLElement>('[data-id="a"] > div')!;
    expect(box.style.width).toBe("170px");
    expect(box.style.height).toBe("170px");
  });

  it("an unknown shape renders as the plain rounded card (no outline drawing)", () => {
    const c = renderOne({ shape: "star" as never });
    expect(c.querySelector('[data-id="a"] svg ellipse, [data-id="a"] svg polygon')).toBeNull();
    expect(c.querySelector('[data-id="a"]')!.textContent).toContain("a");
  });
});

describe("Insert menu keeps the new item's typing focus (pre-existing bug)", () => {
  it("Insert ▸ Text: the new text box keeps focus and survives the menu closing", async () => {
    load([idea("root")]);
    const { nodes } = useEditorStore.getState();
    render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} edges={[]} nodeTypes={{ mindmapNode: MindmapNode }} />
        </div>
        <InsertMenu endpoint="/api/mindmaps/m/attachments" />
      </ReactFlowProvider>,
    );
    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Insert" }), { key: "Enter" });
    });
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Text" })));
    // Let the label take focus and the menu finish closing (its focus return runs late).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    const state = useEditorStore.getState();
    const added = state.nodes.find((n) => n.data.textOnly);
    expect(added).toBeDefined();
    expect(state.editingNodeId).toBe(added!.id);
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Insert" }));
  });
});
