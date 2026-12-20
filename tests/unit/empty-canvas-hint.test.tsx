import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

import {
  EmptyCanvasHint,
  EMPTY_CANVAS_HINT,
  shouldShowEmptyCanvasHint,
  type EmptyCanvasHintState,
} from "@/components/editor/empty-canvas-hint";
import { buildWelcomeContent } from "@/lib/mindmap/templates";
import { useEditorStore } from "@/store/editor-store";

afterEach(cleanup);

const base: EmptyCanvasHintState = {
  pageMindmapId: "m",
  loadedMindmapId: "m",
  readOnly: false,
  nodeCount: 1,
  edgeCount: 0,
  revision: 0,
  focusedNodeId: null,
};

describe("empty-canvas hint (W1.17)", () => {
  it("shows on an untouched map with at most one idea", () => {
    expect(shouldShowEmptyCanvasHint(base)).toBe(true);
    expect(shouldShowEmptyCanvasHint({ ...base, nodeCount: 0 })).toBe(true);
  });

  it.each<[string, Partial<EmptyCanvasHintState>]>([
    ["before this map has loaded (store defaults)", { loadedMindmapId: null }],
    ["while the store still holds another map", { loadedMindmapId: "other" }],
    ["for guests", { readOnly: true }],
    ["with two ideas", { nodeCount: 2 }],
    ["with a line", { edgeCount: 1 }],
    ["after the first edit", { revision: 1 }],
    ["in focus mode", { focusedNodeId: "a" }],
  ])("hidden %s", (_, patch) => {
    expect(shouldShowEmptyCanvasHint({ ...base, ...patch })).toBe(false);
  });

  it("renders one faint, click-through line and goes away after the first edit", () => {
    useEditorStore.getState().loadMindmap({
      id: "m",
      title: "t",
      nodes: [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "" } }],
      edges: [],
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
    useEditorStore.setState({ readOnly: false });
    const { container } = render(<EmptyCanvasHint mindmapId="m" />);
    const hint = container.querySelector<HTMLElement>("[data-empty-canvas-hint]")!;
    expect(hint.textContent).toBe(EMPTY_CANVAS_HINT);
    expect(hint.className).toMatch(/\bpointer-events-none\b/);

    act(() => useEditorStore.getState().updateNodeLabel("a", "First idea"));
    expect(container.querySelector("[data-empty-canvas-hint]")).toBeNull();
  });

  it("is not shown on another map's page while this one is still in the store", () => {
    const { container } = render(<EmptyCanvasHint mindmapId="next" />);
    expect(container.querySelector("[data-empty-canvas-hint]")).toBeNull();
  });

  it("welcome map copy matches the app after W1.13/W1.16", () => {
    const labels = buildWelcomeContent().nodes.map((n) => n.data.label);
    expect(labels).toContain("Insert menu adds text, sticky notes, shapes and files");
    expect(labels).toContain("Press ? to see every shortcut");
    expect(labels.join(" ")).not.toMatch(/Keyboard icon/);
  });
});
