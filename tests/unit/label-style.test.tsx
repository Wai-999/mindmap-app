import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";

import { MindmapNode } from "@/components/editor/nodes/mindmap-node";
import { SelectionMiniToolbar } from "@/components/editor/nodes/node-mini-toolbar";
import { EditableLabel } from "@/components/editor/nodes/editable-label";
import { alignPatch, boldPatch, labelAlign, labelBold, labelWeightClass } from "@/lib/mindmap/node-style";
import { decodeContent } from "@/lib/mindmap/content-codec";
import { mindmapContentSchema } from "@/lib/validations/mindmap";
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

function load(nodes: MindmapNodeType[], selected: string[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.setState({ readOnly, selectedNodeIds: selected, selectedNodeId: selected[0] ?? null });
  useHistoryStore.getState().reset();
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

const data = (id: string) => useEditorStore.getState().nodes.find((n) => n.id === id)!.data;
const labelEl = (id: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"] span.whitespace-pre-wrap`)!;
const openAa = () => act(() => fireEvent.click(screen.getByRole("button", { name: /^Text size:/ })));
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("bold and alignment rules", () => {
  it("absent = each kind's own look: cards left and regular, shapes centred, stickies bold and centred while short", () => {
    expect([labelBold({}), labelAlign({ label: "Idea" })]).toEqual([false, "left"]);
    expect(labelAlign({ label: "Idea", shape: "diamond" })).toBe("center");
    expect(labelAlign({ label: "Idea", shape: "diamond", textOnly: true })).toBe("left");
    expect(labelAlign({ label: "Note", sticky: true })).toBe("center");
    expect(labelAlign({ label: "line one\nline two", sticky: true })).toBe("left");
    expect(labelAlign({ label: "Note", sticky: true }, "typed\ntext")).toBe("left"); // follows live text
    expect(labelBold({ sticky: true })).toBe(true);
    expect(labelWeightClass({})).toBeUndefined();
  });

  it("an explicit choice wins; an alignment from a newer version draws as the kind's own", () => {
    expect(labelAlign({ label: "x", align: "right", shape: "diamond" })).toBe("right");
    expect(labelAlign({ label: "x", sticky: true, align: "left" })).toBe("left");
    expect(labelAlign({ label: "x", shape: "diamond", align: "justify" as never })).toBe("center");
    expect(labelBold({ bold: false, sticky: true })).toBe(false);
    expect([labelWeightClass({ bold: true }), labelWeightClass({ bold: false })]).toEqual(["font-semibold", "font-normal"]);
  });

  it("toggling stores nothing when the result is the kind's own look", () => {
    expect(boldPatch({})).toEqual({ bold: true });
    expect(boldPatch({ bold: true })).toEqual({ bold: undefined });
    expect(boldPatch({ sticky: true })).toEqual({ bold: false });
    expect(boldPatch({ sticky: true, bold: false })).toEqual({ bold: undefined });
    expect(alignPatch({ label: "x" }, "left")).toEqual({ align: undefined });
    expect(alignPatch({ label: "x" }, "center")).toEqual({ align: "center" });
    expect(alignPatch({ label: "x", shape: "pentagon" }, "center")).toEqual({ align: undefined });
    // A sticky's own alignment follows its text, so any choice is kept.
    expect(alignPatch({ label: "x", sticky: true }, "center")).toEqual({ align: "center" });
  });

  it("saved maps keep bold/align; old maps and newer alignments open intact", () => {
    const n = node("a", { bold: true, align: "center" });
    expect(mindmapContentSchema.safeParse({ nodes: [n], edges: [] }).success).toBe(true);
    const content = decodeContent(JSON.stringify({ version: 1, content: { nodes: [node("b", { align: "justify" as never }), node("c")], edges: [] } }));
    expect(content.nodes.map((x) => x.data.align)).toEqual(["justify", undefined]);
    expect(mindmapContentSchema.safeParse({ nodes: [node("d", { align: "justify" as never })], edges: [] }).success).toBe(false);
  });
});

describe("bold and alignment in the Aa menu", () => {
  it("Bold and the alignment buttons change the idea, one undo each, and show what's on", () => {
    load([node("a", { label: "ဝယ်လိုအား Demand" })], ["a"]);
    renderCanvas();
    openAa();
    expect([pressed("Bold"), pressed("Align left"), pressed("Align center")]).toEqual(["false", "true", "false"]);
    act(() => fireEvent.click(screen.getByRole("button", { name: "Bold" })));
    expect(data("a").bold).toBe(true);
    expect(pressed("Bold")).toBe("true");
    expect(labelEl("a").className).toContain("font-semibold");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Align right" })));
    expect(data("a").align).toBe("right");
    expect(labelEl("a").className).toContain("text-right");
    expect([pressed("Align left"), pressed("Align right")]).toEqual(["false", "true"]);
    act(() => useEditorStore.getState().undo());
    expect(data("a").align).toBeUndefined();
    expect(data("a").bold).toBe(true);
    act(() => useEditorStore.getState().undo());
    expect(data("a").bold).toBeUndefined();
  });

  it("a sticky shows Bold on; turning it off draws regular text", () => {
    load([node("s", { sticky: true, color: "#fff3a3", label: "Ship it" }, { width: 180, height: 180 })], ["s"]);
    renderCanvas();
    openAa();
    expect([pressed("Bold"), pressed("Align center")]).toEqual(["true", "true"]);
    act(() => fireEvent.click(screen.getByRole("button", { name: "Bold" })));
    expect(data("s").bold).toBe(false);
    expect(labelEl("s").className).toContain("font-normal");
    act(() => fireEvent.click(screen.getByRole("button", { name: "Align left" })));
    expect(labelEl("s").className).toContain("text-left");
  });

  it("a shape's label is centred by default and can go left", () => {
    load([node("d", { shape: "diamond", label: "ရွေးချယ် Decide" })], ["d"]);
    renderCanvas();
    expect(labelEl("d").className).toContain("text-center");
    openAa();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Align left" })));
    expect(data("d").align).toBe("left");
    expect(labelEl("d").className).toContain("text-left");
    // Back to its own (centred): nothing is stored, so it follows the kind again.
    act(() => fireEvent.click(screen.getByRole("button", { name: "Align center" })));
    expect("align" in data("d") ? data("d").align : undefined).toBeUndefined();
    expect(labelEl("d").className).toContain("text-center");
  });

  it("a text box can be bold and centred", () => {
    load([node("t", { textOnly: true, label: "မှတ်ချက် Remark" })], ["t"]);
    renderCanvas();
    openAa();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Bold" })));
    act(() => fireEvent.click(screen.getByRole("button", { name: "Align center" })));
    expect(labelEl("t").className).toMatch(/text-center.*font-semibold|font-semibold.*text-center/);
  });

  it("maps made before this draw exactly as before (no weight or alignment class added)", () => {
    load([node("a"), node("s", { sticky: true, label: "short" }, { width: 180, height: 180 })]);
    renderCanvas();
    expect(labelEl("a").className).not.toMatch(/font-(semibold|normal)/);
    expect(labelEl("s").className).not.toMatch(/font-(semibold|normal)/);
    expect(labelEl("s").className).toContain("text-center");
  });
});

describe("⌘B while typing a label", () => {
  function editor(onToggleBold = vi.fn()) {
    render(<EditableLabel initialText="ဈေး Price" onCommit={() => {}} onToggleBold={onToggleBold} />);
    return { box: screen.getByRole("textbox", { name: "Label" }), onToggleBold };
  }

  it("⌘B / Ctrl+B bolds the idea instead of the browser formatting the selection", () => {
    const { box, onToggleBold } = editor();
    expect(fireEvent.keyDown(box, { key: "b", metaKey: true })).toBe(false);
    expect(fireEvent.keyDown(box, { key: "ဘ", code: "KeyB", ctrlKey: true })).toBe(false); // Myanmar layout
    expect(onToggleBold).toHaveBeenCalledTimes(2);
  });

  it("⌘I / ⌘U do nothing (no markup the label would lose); typing and other keys pass", () => {
    const { box, onToggleBold } = editor();
    expect(fireEvent.keyDown(box, { key: "i", metaKey: true })).toBe(false);
    expect(fireEvent.keyDown(box, { key: "u", ctrlKey: true })).toBe(false);
    expect(fireEvent.keyDown(box, { key: "b" })).toBe(true);
    expect(fireEvent.keyDown(box, { key: "b", metaKey: true, shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(box, { key: "c", metaKey: true })).toBe(true);
    expect(onToggleBold).not.toHaveBeenCalled();
  });

  it("not while the input method is composing", () => {
    const { box, onToggleBold } = editor();
    fireEvent.keyDown(box, { key: "b", metaKey: true, isComposing: true });
    fireEvent.keyDown(box, { key: "Process", keyCode: 229, metaKey: true });
    expect(onToggleBold).not.toHaveBeenCalled();
  });

  it("on the canvas: ⌘B while editing bolds the idea, keeps the typing, one undo", () => {
    load([node("a", { label: "Price" })], ["a"]);
    useEditorStore.setState({ editingNodeId: "a" });
    renderCanvas();
    const box = screen.getByRole("textbox", { name: "Label" });
    box.textContent = "Price ဈေး";
    act(() => void fireEvent.keyDown(box, { key: "b", metaKey: true }));
    expect(data("a").bold).toBe(true);
    expect(box.className).toContain("font-semibold");
    expect(box.textContent).toBe("Price ဈေး");
    act(() => void fireEvent.keyDown(box, { key: "b", metaKey: true }));
    expect(data("a").bold).toBeUndefined();
    act(() => useEditorStore.getState().undo());
    expect(data("a").bold).toBe(true);
  });
});
