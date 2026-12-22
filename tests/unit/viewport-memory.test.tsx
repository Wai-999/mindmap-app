import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Viewport } from "@xyflow/react";

import { useEditorStore } from "@/store/editor-store";
import { saveView, readSavedView, viewKey } from "@/lib/mindmap/viewport-memory";
import type { MindmapNode } from "@/types/mindmap";

// jsdom never measures ideas, so React Flow is stood in for: what it reports
// (measured or not, which ideas it holds, their boxes, the pane size) and what the
// hook asks of it (fit, or set a view).
const rf = vi.hoisted(() => ({
  initialized: false,
  ids: [] as string[],
  boxes: new Map<string, { x: number; y: number; w: number; h: number }>(),
  fitView: vi.fn(),
  setViewport: vi.fn(),
  getNodes: vi.fn(),
  storeApi: { getState: vi.fn() },
}));
vi.mock("@xyflow/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@xyflow/react")>()),
  useNodesInitialized: () => rf.initialized,
  useReactFlow: () => ({ fitView: rf.fitView, setViewport: rf.setViewport, getNodes: rf.getNodes }),
  useStoreApi: () => rf.storeApi,
}));

import { useViewportMemory, useZoomToListener, ZOOM_TO_EVENT } from "@/components/editor/use-canvas-view";

const node = (id: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } });
function load(mapId: string, ids: string[]) {
  useEditorStore.getState().loadMindmap({ id: mapId, title: "t", nodes: ids.map(node), edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });
}
// React Flow holding these ideas, all measured, at these canvas boxes.
function flowHas(boxes: Record<string, [number, number]>) {
  rf.ids = Object.keys(boxes);
  rf.boxes = new Map(Object.entries(boxes).map(([id, [x, y]]) => [id, { x, y, w: 100, h: 40 }]));
  rf.initialized = true;
}

beforeEach(() => {
  rf.initialized = false;
  rf.ids = [];
  rf.boxes = new Map();
  rf.fitView.mockReset();
  rf.setViewport.mockReset();
  rf.getNodes.mockImplementation(() => rf.ids.map((id) => ({ id })));
  rf.storeApi.getState.mockImplementation(() => ({
    width: 800,
    height: 600,
    nodeLookup: new Map(
      [...rf.boxes].map(([id, b]) => [id, { internals: { positionAbsolute: { x: b.x, y: b.y } }, measured: { width: b.w, height: b.h } }]),
    ),
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("opening a map", () => {
  it("first time on this device: fitted, as before", () => {
    load("m1", ["a", "b"]);
    flowHas({ a: [0, 0], b: [300, 200] });
    renderHook(() => useViewportMemory());
    expect(rf.fitView).toHaveBeenCalledTimes(1);
    expect(rf.fitView).toHaveBeenCalledWith();
    expect(rf.setViewport).not.toHaveBeenCalled();
  });

  it("opens where it was left on this device", () => {
    // Shows canvas x 400–2000 at half size: b (300–400) is just out, c is in.
    saveView("m1", { x: -200, y: -100, zoom: 0.5 });
    load("m1", ["a", "b", "c"]);
    flowHas({ a: [0, 0], b: [300, 200], c: [1500, 900] });
    renderHook(() => useViewportMemory());
    expect(rf.setViewport).toHaveBeenCalledWith({ x: -200, y: -100, zoom: 0.5 });
    expect(rf.fitView).not.toHaveBeenCalled();
  });

  it("fitted instead when the remembered view shows none of its ideas", () => {
    saveView("m1", { x: -5000, y: -5000, zoom: 1 });
    load("m1", ["a"]);
    flowHas({ a: [0, 0] });
    renderHook(() => useViewportMemory());
    expect(rf.fitView).toHaveBeenCalledTimes(1);
    expect(rf.setViewport).not.toHaveBeenCalled();
  });

  it("fitted when what's stored can't be read", () => {
    localStorage.setItem(viewKey("m1"), "{oops");
    load("m1", ["a"]);
    flowHas({ a: [0, 0] });
    renderHook(() => useViewportMemory());
    expect(rf.fitView).toHaveBeenCalledTimes(1);
  });

  it("waits until the ideas are measured, and until React Flow holds this map's ideas", () => {
    load("m1", ["a"]);
    const { rerender } = renderHook(() => useViewportMemory());
    expect(rf.fitView).not.toHaveBeenCalled(); // not measured yet
    flowHas({ old: [0, 0] }); // still the previous map's
    rerender();
    expect(rf.fitView).not.toHaveBeenCalled();
    flowHas({ a: [0, 0] });
    rf.initialized = false;
    rerender();
    expect(rf.fitView).not.toHaveBeenCalled(); // this map's ideas, not measured yet
    rf.initialized = true;
    rerender();
    expect(rf.fitView).toHaveBeenCalledTimes(1);
  });

  it("decided once per map — and again for the next map", () => {
    load("m1", ["a"]);
    flowHas({ a: [0, 0] });
    const { rerender } = renderHook(() => useViewportMemory());
    rerender();
    rerender();
    // A new idea is measured later: the view stays where the user has it.
    rf.initialized = false;
    rerender();
    rf.initialized = true;
    rerender();
    expect(rf.fitView).toHaveBeenCalledTimes(1);
    saveView("m2", { x: 10, y: 10, zoom: 1 });
    act(() => load("m2", ["b"]));
    flowHas({ b: [0, 0] });
    rf.initialized = false;
    rerender();
    rf.initialized = true;
    rerender();
    expect(rf.setViewport).toHaveBeenCalledWith({ x: 10, y: 10, zoom: 1 });
    expect(rf.fitView).toHaveBeenCalledTimes(1);
  });
});

describe("remembering", () => {
  const moved = (onMoveEnd: (e: null, v: Viewport) => void, v: Viewport) => onMoveEnd(null, v);

  it("each move's end is remembered for this map — not before its view is decided", () => {
    load("m1", ["a"]);
    const { result, rerender } = renderHook(() => useViewportMemory());
    moved(result.current as never, { x: 1, y: 2, zoom: 1 });
    expect(readSavedView("m1")).toBeNull();
    flowHas({ a: [0, 0] });
    rerender();
    moved(result.current as never, { x: -40, y: 25.55, zoom: 0.75 });
    expect(readSavedView("m1")).toEqual({ x: -40, y: 25.6, zoom: 0.75 });
    expect(readSavedView("m2")).toBeNull();
  });

  it("the handler never changes (React Flow keeps it)", () => {
    load("m1", ["a"]);
    flowHas({ a: [0, 0] });
    const { result, rerender } = renderHook(() => useViewportMemory());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe("⇧1 / ⇧2 on the canvas", () => {
  it("fits everything, or just the given ideas, with a short glide", () => {
    renderHook(() => useZoomToListener());
    act(() => void window.dispatchEvent(new CustomEvent(ZOOM_TO_EVENT, { detail: null })));
    expect(rf.fitView).toHaveBeenLastCalledWith({ duration: 300, padding: 0.2 });
    act(() => void window.dispatchEvent(new CustomEvent(ZOOM_TO_EVENT, { detail: ["a", "b"] })));
    expect(rf.fitView).toHaveBeenLastCalledWith({ duration: 300, padding: 0.2, nodes: [{ id: "a" }, { id: "b" }] });
  });

  it("with less motion asked for, it jumps instead of gliding (2b-20)", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)", media: query }));
    try {
      renderHook(() => useZoomToListener());
      act(() => void window.dispatchEvent(new CustomEvent(ZOOM_TO_EVENT, { detail: null })));
      expect(rf.fitView).toHaveBeenLastCalledWith({ duration: 0, padding: 0.2 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops listening when the canvas goes (Outline view)", () => {
    const { unmount } = renderHook(() => useZoomToListener());
    unmount();
    act(() => void window.dispatchEvent(new CustomEvent(ZOOM_TO_EVENT, { detail: null })));
    expect(rf.fitView).not.toHaveBeenCalled();
  });
});
