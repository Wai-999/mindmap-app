import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";

import { FrameNode } from "@/components/editor/nodes/frame-node";
import { MindmapNode as MindmapNodeView } from "@/components/editor/nodes/mindmap-node";
import { NodeColorPicker, type ColorTarget } from "@/components/editor/nodes/node-color-picker";
import { branchStrokeColor, inkColor, resolveNewNodeColor, resolveNewRootColor } from "@/lib/mindmap/color";
import { BLACK, NODE_COLORS } from "@/lib/mindmap/defaults";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode, MindmapNodeData } from "@/types/mindmap";

const INK = "var(--node-black)";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const node = (id: string, data: Partial<MindmapNodeData> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});
const stored = (id = "a") => useEditorStore.getState().nodes.find((n) => n.id === id)!.data;

describe("Black in the pickers", () => {
  // Each kind of idea with the button that colours it.
  it.each<[string, Partial<MindmapNodeData>, ColorTarget, string, "color" | "textColor"]>([
    ["card", {}, "fill", "Change color", "color"],
    ["shape", { shape: "diamond" }, "fill", "Change color", "color"],
    ["sticky note", { sticky: true, color: "#fff3a3" }, "fill", "Change color", "color"],
    ["frame", { frame: true }, "fill", "Change color", "color"],
    ["text box (text)", { textOnly: true }, "text", "Change text color", "textColor"],
    ["text box (line)", { textOnly: true }, "line", "Change line color", "color"],
    ["image", { imageOnly: true }, "line", "Change line color", "color"],
    ["file", { fileOnly: true }, "line", "Change line color", "color"],
  ])("%s", (_kind, data, target, button, field) => {
    useEditorStore.setState({ nodes: [node("a", data)], edges: [], readOnly: false, selectedNodeIds: ["a"], selectedNodeId: "a" });
    render(<NodeColorPicker nodeId="a" target={target} />);
    act(() => void fireEvent.click(screen.getByRole("button", { name: button })));
    const more = screen.queryByRole("button", { name: "More colors" });
    if (more) fireEvent.click(more);
    fireEvent.click(screen.getByRole("radio", { name: "Black" }));
    expect(stored()[field]).toBe(BLACK);
    expect(screen.getByRole("radio", { name: "Black" })).toHaveAttribute("aria-checked", "true");
  });
});

describe("Black is chosen, never handed out", () => {
  it("new branches and new main ideas keep cycling through the same 8 colours", () => {
    expect(NODE_COLORS).toHaveLength(8);
    expect(NODE_COLORS as readonly string[]).not.toContain(BLACK);
    const kids = Array.from({ length: 8 }, (_, i) => node(`k${i}`));
    const edges = kids.map((k) => ({ id: `e${k.id}`, source: "r", target: k.id }));
    expect(resolveNewNodeColor([node("r"), ...kids], edges, "r")).toBe(NODE_COLORS[0]);
    expect(resolveNewRootColor(kids, [])).toBe(NODE_COLORS[0]);
  });
});

describe("Black as it's drawn", () => {
  it("thin ink follows the theme; every other colour is untouched", () => {
    expect(inkColor(BLACK)).toBe(INK);
    for (const hex of NODE_COLORS) expect(inkColor(hex)).toBe(hex);
    expect(inkColor(undefined)).toBeUndefined();
  });

  it("lines: from a black idea, and from a pastel note to a black one", () => {
    expect(branchStrokeColor({ label: "", color: BLACK }, { label: "", color: "#ef4444" })).toBe(INK);
    expect(branchStrokeColor({ label: "", sticky: true, color: "#fff3a3" }, { label: "", color: BLACK })).toBe(INK);
  });

  const show = (data: Partial<MindmapNodeData>) => {
    useEditorStore.setState({ nodes: [node("a", data)], edges: [], readOnly: false, selectedNodeIds: [], selectedNodeId: null });
    const props = { id: "a", dragging: false } as unknown as NodeProps<MindmapNode>;
    const { container } = render(<ReactFlowProvider>{data.frame ? <FrameNode {...props} /> : <MindmapNodeView {...props} />}</ReactFlowProvider>);
    return container.innerHTML;
  };

  it("a card's dot and a text box's text use the ink", () => {
    expect(show({ color: BLACK })).toContain(`background-color: ${INK}`);
    cleanup();
    expect(show({ textOnly: true, textColor: BLACK })).toContain(`color: ${INK}`);
  });

  it("a note's paper is really black, with white text and an edge", () => {
    const html = show({ sticky: true, color: BLACK });
    expect(html).toMatch(/background-color: (rgb\(0, 0, 0\)|#000000)/);
    expect(html).toMatch(/[; "]color: (rgb\(255, 255, 255\)|#ffffff)/);
    expect(html).toContain("0 0 0 1px var(--border)");
    expect(html).not.toContain(INK);
  });

  beforeEach(() => useEditorStore.setState({ editingNodeId: null }));
});
