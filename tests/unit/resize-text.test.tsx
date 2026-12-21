import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider, type ResizeDragEvent, type ResizeParams } from "@xyflow/react";

import * as resizeModule from "@/components/editor/nodes/use-resize-text";
import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { SelectionMiniToolbar } from "@/components/editor/nodes/node-mini-toolbar";
import { canFitToText, MAX_FONT_SIZE, resizeTextMode, scaledFontSize, stickyFontSize } from "@/lib/mindmap/node-style";
import { mindmapContentSchema } from "@/lib/validations/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapNode as MindmapNodeType } from "@/types/mindmap";

const { useResizeText } = resizeModule;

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
  vi.restoreAllMocks();
});

const node = (id: string, data: Partial<MindmapNodeType["data"]> = {}, extra: Partial<MindmapNodeType> = {}): MindmapNodeType => ({
  id,
  type: "mindmapNode",
  position: { x: 100, y: 300 },
  measured: { width: 150, height: 44 },
  data: { label: id, ...data },
  ...extra,
});

function load(nodes: MindmapNodeType[], selected: string[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.setState({ readOnly, selectedNodeIds: selected, selectedNodeId: selected[0] ?? null });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();
const get = (id: string) => st().nodes.find((n) => n.id === id)!;
const ev = {} as ResizeDragEvent;
const at = (width: number, height: number): ResizeParams => ({ x: 0, y: 0, width, height });
// What React Flow's resize control sends while a corner is dragged.
const resizeTo = (id: string, width: number, height: number) =>
  act(() =>
    st().onNodesChange([{ type: "dimensions", id, dimensions: { width, height }, resizing: true, setAttributes: true }]),
  );

describe("the rules", () => {
  it("scaledFontSize follows the width ratio, rounded, within 10–160", () => {
    expect(scaledFontSize(14, 150, 300)).toBe(28);
    expect(scaledFontSize(14, 150, 225)).toBe(21);
    expect(scaledFontSize(20, 200, 150)).toBe(15);
    expect(scaledFontSize(40, 100, 1000)).toBe(MAX_FONT_SIZE);
    expect(scaledFontSize(14, 150, 30)).toBe(10);
    expect(scaledFontSize(14, 0, 300)).toBe(14); // nothing to scale from
    expect(MAX_FONT_SIZE).toBe(160);
  });

  it("what a corner drag does to each kind's text", () => {
    expect(resizeTextMode({})).toBe("scale");
    expect(resizeTextMode({ textOnly: true })).toBe("scale");
    expect(resizeTextMode({ shape: "pill" })).toBe("scale");
    expect(resizeTextMode({ shape: "diamond" })).toBe("fit");
    expect(resizeTextMode({ shape: "diamond", fontSize: 20 })).toBe("scale");
    expect(resizeTextMode({ textOnly: true, shape: "diamond" })).toBe("scale");
    expect(resizeTextMode({ sticky: true })).toBe("pin");
    expect(resizeTextMode({ imageOnly: true })).toBeNull();
    expect(resizeTextMode({ fileOnly: true })).toBeNull();
  });

  it("Fit to text is for a resized idea or text box", () => {
    expect(canFitToText({ width: 300, height: 80, data: {} })).toBe(true);
    expect(canFitToText({ data: {} })).toBe(false);
    expect(canFitToText({ width: 180, height: 180, data: { sticky: true } })).toBe(false);
    expect(canFitToText({ width: 240, height: 180, data: { imageOnly: true } })).toBe(false);
  });

  it("text up to 160 px saves; old sizes still open", () => {
    const ok = (fontSize: number) => mindmapContentSchema.safeParse({ nodes: [node("a", { fontSize })], edges: [] }).success;
    expect([ok(40), ok(64), ok(160), ok(161), ok(9)]).toEqual([true, true, true, false, false]);
  });
});

describe("the store", () => {
  beforeEach(() => load([node("a", { label: "Demand" }, { width: 300, height: 88 }), node("s", { sticky: true }, { width: 180, height: 180 })]));

  it("the font a resize ends with is part of the resize's undo step, clamped", () => {
    act(() => st().commitBeforeDrag());
    resizeTo("a", 600, 176);
    act(() => st().setResizedFontSize("a", 999));
    expect([get("a").width, get("a").data.fontSize]).toEqual([600, 160]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    act(() => st().undo());
    expect([get("a").width, get("a").data.fontSize]).toEqual([300, undefined]);
  });

  it("Fit to text clears the size and keeps the text size; one undo; not on stickies or view-only maps", () => {
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "a" ? { ...n, data: { ...n.data, fontSize: 28 } } : n)) }));
    expect(st().fitNodeToText("s")).toBe(false);
    expect(st().fitNodeToText("a")).toBe(true);
    expect(["width" in get("a"), "height" in get("a"), get("a").data.fontSize]).toEqual([false, false, 28]);
    expect(st().fitNodeToText("a")).toBe(false); // nothing left to clear
    act(() => st().undo());
    expect([get("a").width, get("a").height]).toEqual([300, 88]);
    useEditorStore.setState({ readOnly: true });
    expect(st().fitNodeToText("a")).toBe(false);
    act(() => st().setResizedFontSize("a", 40));
    expect(get("a").data.fontSize).toBe(28);
  });
});

describe("a corner drag", () => {
  beforeEach(() =>
    load([node("a", { label: "Demand" }), node("s", { sticky: true, label: "Ship it" }, { width: 180, height: 180 })]),
  );

  it("an idea: the text grows with the width, live, written once on release; one undo restores size and text", () => {
    const { result } = renderHook(() => useResizeText("a", "scale", 14));
    act(() => result.current.onResizeStart(ev, at(150, 44)));
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(result.current.liveFont).toBe(14);
    resizeTo("a", 300, 88);
    act(() => result.current.onResize(ev, at(300, 88)));
    expect(result.current.liveFont).toBe(28);
    expect(get("a").data.fontSize).toBeUndefined(); // not stored while dragging
    act(() => result.current.onResizeEnd(ev, at(300, 88)));
    expect(result.current.liveFont).toBeNull();
    expect(get("a").data.fontSize).toBe(28);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    act(() => st().undo());
    expect([get("a").width, get("a").data.fontSize]).toEqual([undefined, undefined]);
  });

  it("pressing a corner without moving changes nothing", () => {
    const { result } = renderHook(() => useResizeText("a", "scale", 14));
    act(() => result.current.onResizeStart(ev, at(150, 44)));
    act(() => result.current.onResizeEnd(ev, at(150, 44)));
    expect(get("a").data.fontSize).toBeUndefined();
    expect(result.current.liveFont).toBeNull();
  });

  it("a sticky: the paper grows, the text stays; a paper too small for it shrinks the text to fit", () => {
    const { result } = renderHook(() => useResizeText("s", "pin", 40));
    act(() => result.current.onResizeStart(ev, at(180, 180)));
    act(() => result.current.onResize(ev, at(360, 300)));
    expect(result.current.liveFont).toBe(40);
    act(() => result.current.onResizeEnd(ev, at(360, 300)));
    expect(get("s").data.fontSize).toBe(40);

    act(() => result.current.onResizeStart(ev, at(360, 300)));
    act(() => result.current.onResize(ev, at(100, 80)));
    const fits = stickyFontSize(100, 80, "Ship it");
    expect(fits).toBeLessThan(40);
    expect(result.current.liveFont).toBe(fits);
    act(() => result.current.onResizeEnd(ev, at(100, 80)));
    expect(get("s").data.fontSize).toBe(fits);
  });

  it("a shape that fits its own text: nothing written, still one undo step", () => {
    const { result } = renderHook(() => useResizeText("a", "fit", 18));
    act(() => result.current.onResizeStart(ev, at(150, 150)));
    act(() => result.current.onResize(ev, at(300, 300)));
    act(() => result.current.onResizeEnd(ev, at(300, 300)));
    expect(result.current.liveFont).toBeNull();
    expect(get("a").data.fontSize).toBeUndefined();
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("the handlers keep their identity while the text size changes, and start from the latest size", () => {
    const { result, rerender } = renderHook(({ font }) => useResizeText("a", "scale", font), { initialProps: { font: 14 } });
    const first = result.current;
    rerender({ font: 20 });
    expect([result.current.onResizeStart, result.current.onResize, result.current.onResizeEnd]).toEqual([
      first.onResizeStart,
      first.onResize,
      first.onResizeEnd,
    ]);
    act(() => result.current.onResizeStart(ev, at(100, 40)));
    act(() => result.current.onResize(ev, at(200, 80)));
    expect(result.current.liveFont).toBe(40);
  });
});

describe("on the canvas", () => {
  function renderCanvas() {
    const { nodes } = st();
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
  const labelPx = (id: string) =>
    document.querySelector(`.react-flow__node[data-id="${id}"] [data-label-px]`)?.getAttribute("data-label-px");

  it("while dragging, ideas, text boxes and stickies draw the live text size", () => {
    vi.spyOn(resizeModule, "useResizeText").mockImplementation(() => ({
      liveFont: 50,
      onResizeStart: () => {},
      onResize: () => {},
      onResizeEnd: () => {},
    }));
    load([
      node("a", { label: "ဝယ်လိုအား Demand" }),
      node("t", { textOnly: true, label: "မှတ်ချက် Note" }),
      node("s", { sticky: true, label: "Ship it" }, { width: 180, height: 180 }),
      node("d", { shape: "diamond", label: "Decide", fontSize: 20 }),
    ]);
    renderCanvas();
    expect(["a", "t", "s", "d"].map(labelPx)).toEqual(["50", "50", "50", "50"]);
  });

  it("each kind asks for its own resize behaviour, starting from the size it's drawn at", () => {
    const calls = new Map<string, [unknown, unknown]>();
    const real = resizeModule.useResizeText;
    vi.spyOn(resizeModule, "useResizeText").mockImplementation((id, mode, font) => {
      calls.set(id, [mode, font]);
      return real(id, mode, font);
    });
    load([
      node("a", { label: "Demand" }),
      node("big", { label: "Supply", size: "large" }),
      node("t", { textOnly: true, label: "Note" }),
      node("s", { sticky: true, label: "Ship it" }, { width: 180, height: 180 }),
      node("d", { shape: "diamond", label: "Decide", fontSize: 20 }),
      node("f", { shape: "diamond", label: "Fits" }),
      node("i", { imageOnly: true, label: "Photo" }),
    ]);
    renderCanvas();
    expect(calls.get("a")).toEqual(["scale", 14]);
    expect(calls.get("big")).toEqual(["scale", 18]);
    expect(calls.get("t")).toEqual(["scale", 14]);
    expect(calls.get("s")).toEqual(["pin", stickyFontSize(180, 180, "Ship it")]);
    expect(calls.get("d")).toEqual(["scale", 20]);
    expect(calls.get("f")?.[0]).toBe("fit");
    expect(calls.get("i")?.[0]).toBeNull();
  });

  it("ideas resized before this keep the size they're drawn at until resized again", () => {
    load([node("a", { label: "Demand" }, { width: 300, height: 100 })]);
    renderCanvas();
    expect(labelPx("a")).toBe("24"); // the old height-driven size (100 × 0.2 + 4)
    expect(get("a").data.fontSize).toBeUndefined();
  });

  it("the … menu offers Fit to text once an idea has been resized", () => {
    load([node("a", { label: "Demand", fontSize: 30 }, { width: 400, height: 120 })], ["a"]);
    renderCanvas();
    act(() => fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" }));
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: /Fit to text/ })));
    expect(["width" in get("a"), get("a").data.fontSize]).toEqual([false, 30]);
    act(() => fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" }));
    expect(screen.queryByRole("menuitem", { name: /Fit to text/ })).toBeNull();
  });
});
