import { describe, it, expect, afterEach, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

import { NodeColorPicker } from "@/components/editor/nodes/node-color-picker";
import { NODE_SWATCHES } from "@/lib/mindmap/defaults";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode } from "@/types/mindmap";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const idea = (id: string, color?: string): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label: id, color },
});

function open(props: { nodeId: string; bulk?: boolean } = { nodeId: "a" }) {
  render(<NodeColorPicker {...props} />);
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: props.bulk ? "Change color of selected" : "Change color" }));
  });
  return screen.getAllByRole("radio");
}

describe("NodeColorPicker", () => {
  beforeEach(() => {
    useEditorStore.setState({
      nodes: [idea("a", "#10b981"), idea("b", "#6366f1")],
      edges: [],
      readOnly: false,
      selectedNodeIds: [],
      selectedNodeId: null,
    });
  });
  afterEach(cleanup);

  it("is a radiogroup of the 8 named colours, in palette order", () => {
    const radios = open();
    expect(screen.getByRole("radiogroup", { name: "Color" })).toBeInTheDocument();
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(NODE_SWATCHES.map((s) => s.name));
    expect(radios.map((r) => r.getAttribute("title"))).toEqual(NODE_SWATCHES.map((s) => s.name));
  });

  it("marks the idea's current colour as checked, with a check glyph, and makes it the Tab stop", () => {
    const radios = open();
    const emerald = screen.getByRole("radio", { name: "Emerald" });
    expect(emerald).toHaveAttribute("aria-checked", "true");
    expect(emerald.querySelector("svg")).not.toBeNull();
    expect(radios.filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([emerald]);
    expect(screen.getByRole("radio", { name: "Indigo" }).querySelector("svg")).toBeNull();
  });

  it("clicking a swatch recolours the idea", () => {
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Red" }));
    expect(useEditorStore.getState().nodes.find((n) => n.id === "a")?.data.color).toBe("#ef4444");
  });

  it("arrow keys move focus (wrapping) without recolouring", () => {
    open();
    const emerald = screen.getByRole("radio", { name: "Emerald" });
    emerald.focus();
    fireEvent.keyDown(emerald, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Blue" }));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Teal" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Indigo" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Teal" }));
    expect(useEditorStore.getState().nodes.find((n) => n.id === "a")?.data.color).toBe("#10b981");
  });

  it("bulk mode checks nothing and recolours the whole selection", () => {
    useEditorStore.setState({ selectedNodeIds: ["a", "b"], selectedNodeId: "b" });
    const radios = open({ nodeId: "b", bulk: true });
    expect(radios.every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    expect(radios[0].tabIndex).toBe(0);
    fireEvent.click(screen.getByRole("radio", { name: "Amber" }));
    const colors = useEditorStore.getState().nodes.map((n) => n.data.color);
    expect(colors).toEqual(["#f59e0b", "#f59e0b"]);
  });
});
