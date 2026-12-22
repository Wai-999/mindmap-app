import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { StructureRepairBanner } from "@/components/editor/structure-repair-banner";
import { useEditorStore } from "@/store/editor-store";
import { getParentId, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import type { MindmapContent, MindmapEdge, MindmapNode } from "@/types/mindmap";

const toastMock = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

// "Repair structure" on open (2b-15): never a silent rewrite, one undo step.

const idea = (id: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } });
const line = (source: string, target: string): MindmapEdge => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });

// c has two parents, and a line points at an idea that's gone.
const broken: MindmapContent = {
  nodes: [idea("a"), idea("b"), idea("c")],
  edges: [line("a", "c"), line("b", "c"), line("a", "gone")],
};
const healthy: MindmapContent = { nodes: [idea("a"), idea("b")], edges: [line("a", "b")] };

let mapCount = 0;
function open(content: MindmapContent) {
  const id = `map-${++mapCount}`; // a fresh map each time (answers are remembered per map)
  useEditorStore.getState().loadMindmap({ id, title: "t", nodes: content.nodes, edges: content.edges, updatedAt: "2024-01-01T00:00:00.000Z" });
  const view = render(<StructureRepairBanner key={id} mindmapId={id} content={content} />);
  return { id, ...view };
}

beforeEach(() => toastMock.success.mockClear());
afterEach(cleanup);

describe("StructureRepairBanner (2b-15)", () => {
  it("a healthy map shows nothing", () => {
    const { container } = open(healthy);
    expect(container.innerHTML).toBe("");
  });

  it("a map with problems says how many, and changes nothing by itself", () => {
    open(broken);
    expect(screen.getByRole("status").textContent).toContain("2 lines in this map don't fit its branches");
    expect(useEditorStore.getState().edges).toEqual(broken.edges);
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("one problem is said in the singular", () => {
    open({ nodes: [idea("a")], edges: [line("a", "a")] });
    expect(screen.getByRole("status").textContent).toContain("A line in this map doesn't fit its branches");
  });

  it("Repair structure fixes the branches in one undo step, and the banner goes", () => {
    open(broken);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Repair structure" }));
    });
    const { edges, nodes } = useEditorStore.getState();
    expect(nodes).toEqual(broken.nodes);
    expect(edges.filter(isHierarchyEdge)).toEqual([line("a", "c")]);
    expect(edges.filter((e) => !isHierarchyEdge(e))).toEqual([{ ...line("b", "c"), data: { kind: "link" } }]);
    expect(getParentId(edges, "c")).toBe("a");
    expect(screen.queryByRole("status")).toBeNull();
    expect(toastMock.success).toHaveBeenCalledWith("Structure repaired — Undo puts it back as it was.");

    act(() => useEditorStore.getState().undo());
    expect(useEditorStore.getState().edges).toEqual(broken.edges);
  });

  it("the repair uses the map as it is now, not as it opened", () => {
    open(broken);
    act(() => useEditorStore.getState().addChildNode("a"));
    const before = useEditorStore.getState().nodes.length;
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Repair structure" }));
    });
    expect(useEditorStore.getState().nodes).toHaveLength(before);
  });

  it("Not now hides it; coming back to the map's canvas doesn't bring it back", () => {
    const { id, unmount } = open(broken);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    });
    expect(screen.queryByRole("status")).toBeNull();
    expect(useEditorStore.getState().edges).toEqual(broken.edges);
    unmount();
    render(<StructureRepairBanner key={id} mindmapId={id} content={broken} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a repaired map's banner stays gone after switching views too", () => {
    const { id, unmount } = open(broken);
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Repair structure" }));
    });
    unmount();
    render(<StructureRepairBanner key={id} mindmapId={id} content={broken} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("not shown to someone who can only view the map, nor over focus or connect mode", () => {
    open(broken);
    act(() => useEditorStore.setState({ readOnly: true }));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => useEditorStore.setState({ readOnly: false, focusedNodeId: "a" }));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => useEditorStore.setState({ focusedNodeId: null, connectFromId: "a" }));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => useEditorStore.setState({ connectFromId: null }));
    expect(screen.getByRole("status")).toBeTruthy();
  });
});
