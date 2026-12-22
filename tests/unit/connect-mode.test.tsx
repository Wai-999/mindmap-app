import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";

import { ConnectModeBanner } from "@/components/editor/connect-mode-banner";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { connectToWithToast } from "@/lib/mindmap/connect-selected";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const toastMock = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: toastMock }));

function node(id: string, x = 0, y = 0): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, width: 100, height: 40, data: { label: id } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}

function load(nodes: MindmapNode[], edges: MindmapEdge[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({
    id: "m1",
    title: "Test",
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    readOnly,
  });
  useHistoryStore.getState().reset();
}

const key = (k: string, opts: Partial<KeyboardEventInit> = {}) =>
  window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...opts }));
const st = () => useEditorStore.getState();

beforeEach(() => {
  toastMock.mockReset();
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("connect mode (2b-2) — store", () => {
  beforeEach(() => load([node("a"), node("b", 300), node("c", 0, 300)], [branch("a", "c")]));

  it("starts from an idea that exists, and never on a view-only map", () => {
    expect(st().startConnecting("nope")).toBe(false);
    expect(st().connectFromId).toBeNull();
    expect(st().startConnecting("a")).toBe(true);
    expect(st().connectFromId).toBe("a");

    load([node("a")], [], true);
    expect(st().startConnecting("a")).toBe(false);
    expect(st().connectFromId).toBeNull();
  });

  it("clicking another idea links the two as one undo step, ends the mode and selects the link", () => {
    st().startConnecting("a");
    const revision = st().revision;
    const result = st().connectTo("b");

    expect(result.edgeId).toBe("e_a_b");
    const edge = st().edges.find((e) => e.id === "e_a_b");
    expect(edge?.data?.kind).toBe("link");
    expect(st().connectFromId).toBeNull();
    expect(st().selectedEdgeId).toBe("e_a_b");
    expect(st().revision).toBe(revision + 1);
    expect(useHistoryStore.getState().past).toHaveLength(1);

    st().undo();
    expect(st().edges.some((e) => e.id === "e_a_b")).toBe(false);
  });

  it("clicking the starting idea just ends the mode, with nothing to undo", () => {
    st().startConnecting("a");
    expect(st().connectTo("a")).toEqual({ blocked: "same" });
    expect(st().connectFromId).toBeNull();
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it("an idea that's already connected says why and stays in connect mode for another pick", () => {
    st().startConnecting("a");
    expect(st().connectTo("c")).toEqual({ blocked: "branch" });
    expect(st().connectFromId).toBe("a");

    st().connectTo("b");
    st().startConnecting("b");
    expect(st().connectTo("a")).toEqual({ blocked: "link" });
    expect(st().connectFromId).toBe("b");
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it("clicking empty canvas makes a new idea there, linked, ready to type; one undo removes both", () => {
    st().startConnecting("a");
    const id = st().connectAt({ x: 500, y: 500 });

    expect(id).toBeTruthy();
    const made = st().nodes.find((n) => n.id === id);
    expect(made?.position).toEqual({ x: 500, y: 500 });
    expect(st().edges.find((e) => e.source === "a" && e.target === id)?.data?.kind).toBe("link");
    expect(st().editingNodeId).toBe(id);
    expect(st().connectFromId).toBeNull();

    st().undo();
    expect(st().nodes.some((n) => n.id === id)).toBe(false);
    expect(st().edges.some((e) => e.target === id)).toBe(false);
  });

  it("does nothing when not connecting", () => {
    expect(st().connectTo("b")).toEqual({});
    expect(st().connectAt({ x: 1, y: 1 })).toBeNull();
    expect(st().nodes).toHaveLength(3);
  });

  it("a starting idea that's gone (deleted meanwhile) ends the mode without linking", () => {
    st().startConnecting("b");
    st().deleteNodeAndSubtree("b");
    expect(st().connectTo("a")).toEqual({});
    expect(st().connectFromId).toBeNull();
    expect(st().edges.filter((e) => e.data?.kind === "link")).toHaveLength(0);
  });

  it("undo, loading another map and replacing the content all end it", () => {
    st().startConnecting("a");
    st().connectTo("b");
    st().startConnecting("b");
    st().undo();
    expect(st().connectFromId).toBeNull();

    st().startConnecting("a");
    st().replaceContent([node("x")], [], "New");
    expect(st().connectFromId).toBeNull();

    load([node("a")]);
    st().startConnecting("a");
    load([node("a")]);
    expect(st().connectFromId).toBeNull();
  });
});

describe("connect mode — toast", () => {
  beforeEach(() => load([node("a"), node("b", 300), node("c", 0, 300)], [branch("a", "c")]));

  it("a new link offers Undo; a refused one says why; the idea itself says nothing", () => {
    st().startConnecting("a");
    connectToWithToast("c");
    expect(toastMock).toHaveBeenLastCalledWith("Those ideas are already connected by their branch");

    toastMock.mockReset();
    connectToWithToast("a");
    expect(toastMock).not.toHaveBeenCalled();

    st().startConnecting("a");
    expect(connectToWithToast("b")).toBe("e_a_b");
    const [message, opts] = toastMock.mock.calls[0];
    expect(message).toBe("Connection added");
    opts.action.onClick();
    expect(st().edges.some((e) => e.id === "e_a_b")).toBe(false);
  });
});

describe("connect mode — keys", () => {
  beforeEach(() => load([node("a"), node("b", 300), node("c", 0, 300)]));

  it("L with one idea selected starts it; L again cancels", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().selectNode("a");
    key("l");
    expect(st().connectFromId).toBe("a");
    key("l");
    expect(st().connectFromId).toBeNull();
  });

  it("Escape cancels it first and keeps the selection; the next Escape clears the selection", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().selectNode("a");
    st().setFocusedNode("a");
    key("l");
    key("Escape");
    expect(st().connectFromId).toBeNull();
    expect(st().focusedNodeId).toBe("a");
    expect(st().selectedNodeIds).toEqual(["a"]);
  });

  it("L with two or more selected still connects them all at once", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    useEditorStore.setState({ selectedNodeId: "b", selectedNodeIds: ["a", "b"] });
    key("l");
    expect(st().connectFromId).toBeNull();
    expect(st().edges.filter((e) => e.data?.kind === "link")).toHaveLength(1);
  });

  it("not with nothing selected, Shift+L, Cmd+L, or on a view-only map", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    key("l");
    expect(st().connectFromId).toBeNull();
    st().selectNode("a");
    key("L", { shiftKey: true });
    key("l", { metaKey: true });
    expect(st().connectFromId).toBeNull();

    load([node("a")], [], true);
    st().selectNode("a");
    key("l");
    expect(st().connectFromId).toBeNull();
  });
});

describe("connect mode — banner", () => {
  beforeEach(() => load([node("a"), node("b", 300)]));

  it("shows only while connecting, names the idea, and Cancel ends it", () => {
    const { container } = render(<ConnectModeBanner />);
    expect(container).toBeEmptyDOMElement();

    act(() => {
      st().startConnecting("a");
    });
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("“a”");

    fireEvent.click(screen.getByRole("button", { name: "Cancel connecting" }));
    expect(st().connectFromId).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("hides when its idea is gone", () => {
    const { container } = render(<ConnectModeBanner />);
    act(() => {
      st().startConnecting("b");
      st().deleteNodeAndSubtree("b");
    });
    expect(container).toBeEmptyDOMElement();
  });
});
