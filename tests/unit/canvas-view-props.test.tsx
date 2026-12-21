import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { useEditorStore } from "@/store/editor-store";
import { setSnapToGrid } from "@/components/editor/use-snap-to-grid";
import type { MindmapNode } from "@/types/mindmap";

// What 2b-9 hands React Flow — the parts jsdom can't act out (no wheel, no layout):
// React Flow is the real one, with its props noted on the way in.
const seen = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@xyflow/react", async (importOriginal) => {
  const rf = await importOriginal<typeof import("@xyflow/react")>();
  const { createElement } = await import("react");
  return {
    ...rf,
    ReactFlow: (props: Parameters<typeof rf.ReactFlow>[0]) => {
      seen.props.push(props as Record<string, unknown>);
      return createElement(rf.ReactFlow, props);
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
  seen.props = [];
  setSnapToGrid(false);
  localStorage.clear();
});

const node = (id: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } });
const last = () => seen.props.at(-1)!;
const space = (type: "keydown" | "keyup") =>
  act(() => void document.body.dispatchEvent(new KeyboardEvent(type, { key: " ", code: "Space", bubbles: true, cancelable: true })));

function renderCanvas() {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "t", nodes: [node("a")], edges: [], updatedAt: new Date().toISOString() });
  render(
    <ReactFlowProvider>
      <div style={{ width: 800, height: 600 }}>
        <MindmapCanvas endpoint="/api/mindmaps/m1" />
      </div>
    </ReactFlowProvider>,
  );
}

describe("the canvas's view settings", () => {
  it("opens on the remembered view, not React Flow's own fit, and remembers each move", () => {
    renderCanvas();
    expect(last().fitView).toBeFalsy(); // a second fit would undo the remembered view
    expect(typeof last().onMoveEnd).toBe("function");
  });

  it("Space is ours: React Flow's own Space key is off; the wheel pans only while it's held", () => {
    renderCanvas();
    expect(last().panActivationKeyCode).toBeNull();
    expect(last().panOnScroll).toBe(false);
    space("keydown");
    expect(last().panOnScroll).toBe(true);
    space("keyup");
    expect(last().panOnScroll).toBe(false);
  });

  it("zooms between the same limits the view memory accepts", () => {
    renderCanvas();
    expect(last().minZoom).toBe(0.1);
    expect(last().maxZoom).toBe(2);
  });
});

describe("snapping (2b-10)", () => {
  it("off until turned on in the Tidy menu; then on a 20 grid", () => {
    renderCanvas();
    expect(last().snapToGrid).toBe(false);
    act(() => setSnapToGrid(true));
    expect(last().snapToGrid).toBe(true);
    expect(last().snapGrid).toEqual([20, 20]);
  });

  it("the dots sit on the grid, so snapped ideas land on them", () => {
    renderCanvas();
    const pattern = document.querySelector("pattern")!;
    const dot = pattern.querySelector("circle")!;
    expect(pattern.getAttribute("width")).toBe("20");
    // Dot centre = −shift + its radius: 0 → on multiples of 20, at zoom 1.
    const shift = Number(/translate\(-([\d.]+),/.exec(pattern.getAttribute("patternTransform") ?? "")?.[1]);
    expect(Number(dot.getAttribute("cx")) - shift).toBe(0);
  });
});
