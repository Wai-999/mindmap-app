import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";

import {
  CANCEL_MARGIN_PX,
  connectionBlocker,
  planSelectedConnections,
  resolveConnectEnd,
} from "@/lib/mindmap/connections";
import { useEditorStore } from "@/store/editor-store";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const node = (id: string, x = 0, y = 0): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  measured: { width: 150, height: 44 },
  data: { label: id },
});
const branch = (source: string, target: string): MindmapEdge => ({ id: `b_${source}_${target}`, type: "mindmapEdge", source, target });
const link = (source: string, target: string): MindmapEdge => ({
  id: `l_${source}_${target}`,
  type: "mindmapEdge",
  source,
  target,
  data: { kind: "link" },
});

function load(nodes: MindmapNode[], edges: MindmapEdge[], selected: string[] = []) {
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes, edges, updatedAt: "2024-01-01T00:00:00.000Z" });
  useEditorStore.setState({ selectedNodeIds: selected, selectedNodeId: selected[selected.length - 1] ?? null });
}
const state = () => useEditorStore.getState();
const links = () => state().edges.filter((e) => e.data?.kind === "link");

describe("connectionBlocker", () => {
  it("names why a pair can't get a link, in either direction", () => {
    const edges = [branch("p", "c"), link("x", "y")];
    expect(connectionBlocker(edges, "c", "p")).toBe("branch");
    expect(connectionBlocker(edges, "y", "x")).toBe("link");
    expect(connectionBlocker(edges, "p", "p")).toBe("same");
    expect(connectionBlocker(edges, "p", "x")).toBeNull();
  });
});

describe("resolveConnectEnd (released on empty canvas)", () => {
  const rect = { x: 100, y: 100, width: 150, height: 44 };

  it("cancels on the source node or within the '+' ring around it", () => {
    expect(resolveConnectEnd("plus-right", { x: 160, y: 120 }, rect)).toBe("cancel");
    expect(resolveConnectEnd("plus-right", { x: 250 + CANCEL_MARGIN_PX, y: 120 }, rect)).toBe("cancel");
    expect(resolveConnectEnd("top", { x: 100, y: 100 - CANCEL_MARGIN_PX }, rect)).toBe("cancel");
  });

  it("left/right '+' make a child; up/down '+' and the strips make a linked idea", () => {
    const far = { x: 600, y: 400 };
    expect(resolveConnectEnd("plus-right", far, rect)).toBe("child");
    expect(resolveConnectEnd("plus-left", far, rect)).toBe("child");
    expect(resolveConnectEnd("plus-up", far, rect)).toBe("linked");
    expect(resolveConnectEnd("plus-down", far, rect)).toBe("linked");
    expect(resolveConnectEnd("right", far, rect)).toBe("linked");
    expect(resolveConnectEnd(null, far, rect)).toBe("linked");
  });
});

describe("planSelectedConnections", () => {
  it("two ideas → one link; more → each to the primary (last selected)", () => {
    expect(planSelectedConnections([], ["a", "b"], "b")).toEqual([["a", "b"]]);
    expect(planSelectedConnections([], ["a", "b", "c"], "c")).toEqual([
      ["a", "c"],
      ["b", "c"],
    ]);
  });

  it("skips pairs already connected by a branch or a link; no primary → nothing", () => {
    expect(planSelectedConnections([branch("c", "a"), link("b", "c")], ["a", "b", "d", "c"], "c")).toEqual([["d", "c"]]);
    expect(planSelectedConnections([], ["a", "b"], null)).toEqual([]);
  });
});

describe("store connectSelectedNodes", () => {
  it("adds the links as ONE undo step and returns the count", () => {
    load([node("a"), node("b"), node("c")], [], ["a", "b", "c"]);
    expect(state().connectSelectedNodes()).toBe(2);
    expect(links().map((e) => [e.source, e.target])).toEqual([
      ["a", "c"],
      ["b", "c"],
    ]);
    state().undo();
    expect(links()).toHaveLength(0);
  });

  it("adds nothing (and no history) when everything is already connected or read-only", () => {
    load([node("a"), node("b")], [branch("a", "b")], ["a", "b"]);
    expect(state().connectSelectedNodes()).toBe(0);
    expect(state().edges).toHaveLength(1);

    load([node("a"), node("b")], [], ["a", "b"]);
    useEditorStore.setState({ readOnly: true });
    expect(state().connectSelectedNodes()).toBe(0);
    useEditorStore.setState({ readOnly: false });
  });

  it("addLinkEdge still refuses a second connection between the same pair", () => {
    load([node("a"), node("b")], [link("a", "b")]);
    expect(state().addLinkEdge("b", "a")).toBeNull();
    expect(state().addLinkEdge("a", "a")).toBeNull();
  });
});

describe("L key", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const press = (key: string, opts: Partial<KeyboardEventInit> = {}) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));

  it("connects 2+ selected ideas; does nothing with one selected or with a modifier", () => {
    load([node("a"), node("b")], [], ["a"]);
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    press("l");
    expect(links()).toHaveLength(0);

    useEditorStore.setState({ selectedNodeIds: ["a", "b"], selectedNodeId: "b" });
    press("l", { metaKey: true });
    expect(links()).toHaveLength(0);
    press("l");
    expect(links().map((e) => [e.source, e.target])).toEqual([["a", "b"]]);
  });

  it("works on a non-Latin keyboard layout (physical L key)", () => {
    load([node("a"), node("b")], [], ["a", "b"]);
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m"));
    press("ႏ", { code: "KeyL" });
    expect(links()).toHaveLength(1);
  });
});
