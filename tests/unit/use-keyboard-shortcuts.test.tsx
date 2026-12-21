import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";

import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode, MindmapEdge } from "@/types/mindmap";

function makeNode(id: string, x: number, y: number): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, width: 100, height: 40, data: { label: id } };
}
function makeEdge(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}

function dispatchKey(key: string, opts: Partial<KeyboardEventInit> = {}) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
}

function load(nodes: MindmapNode[], edges: MindmapEdge[]) {
  useEditorStore.getState().loadMindmap({
    id: "m1",
    title: "Test",
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  });
}

// The directional math itself is covered by spatial-nav.test.ts — this covers the
// hook's wiring: that arrow keys actually reach the store, that a cold start (no
// selection yet) can bootstrap one, and that F2 opens editing without touching
// Enter's own established "add a sibling" behavior.
describe("useKeyboardShortcuts (arrow-key navigation + F2-to-edit)", () => {
  beforeEach(() => {
    load(
      [makeNode("root", 0, 0), makeNode("right-child", 300, 0), makeNode("second-root", 0, 400)],
      [makeEdge("root", "right-child")],
    );
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("selects a root node on the first arrow press when nothing is selected yet", () => {
    expect(useEditorStore.getState().selectedNodeId).toBeNull();
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));

    dispatchKey("ArrowRight");

    expect(useEditorStore.getState().selectedNodeId).not.toBeNull();
  });

  it("moves selection to the geometrically nearest node in the pressed direction", () => {
    useEditorStore.getState().selectNode("root");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));

    dispatchKey("ArrowRight");
    expect(useEditorStore.getState().selectedNodeId).toBe("right-child");
  });

  it("F2 opens the selected node for editing", () => {
    useEditorStore.getState().selectNode("root");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));

    dispatchKey("F2");

    expect(useEditorStore.getState().editingNodeId).toBe("root");
  });

  it("Enter still adds a sibling instead of editing (F2 owns editing, not Enter)", () => {
    useEditorStore.getState().selectNode("right-child");
    const nodesBefore = useEditorStore.getState().nodes.length;
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));

    dispatchKey("Enter");

    expect(useEditorStore.getState().nodes.length).toBe(nodesBefore + 1);
  });

  it("ignores arrow keys while actively typing a label", () => {
    useEditorStore.getState().selectNode("root");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));

    // Dispatched on the input itself (not window) so the listener's e.target
    // correctly reflects it, matching what a real keypress while typing looks like.
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    document.body.removeChild(input);

    expect(useEditorStore.getState().selectedNodeId).toBe("root");
  });
});

describe("useKeyboardShortcuts (scope: menus, dialogs, presentation, layouts)", () => {
  beforeEach(() => {
    load(
      [makeNode("root", 0, 0), makeNode("child", 300, 0)],
      [makeEdge("root", "child")],
    );
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  function dispatchFrom(el: Element, key: string, opts: Partial<KeyboardEventInit> = {}) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
  }

  function mount(html: string): HTMLElement {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);
    return wrapper;
  }

  it("Delete inside a dialog does not delete the selected idea", () => {
    useEditorStore.getState().selectNode("child");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    const dialog = mount('<div role="dialog"><button id="b">ok</button></div>');
    dispatchFrom(dialog.querySelector("#b")!, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).toContain("child");
  });

  it("Delete inside a menu does not delete the selected idea", () => {
    useEditorStore.getState().selectNode("child");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    const menu = mount('<div role="menu"><div role="menuitem" id="m" tabindex="-1">x</div></div>');
    dispatchFrom(menu.querySelector("#m")!, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).toContain("child");
  });

  it("Delete while presenting (an aria-modal overlay is open) does nothing", () => {
    useEditorStore.getState().selectNode("child");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    mount('<div role="dialog" aria-modal="true" aria-label="Presentation"></div>');
    dispatchFrom(document.body, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).toContain("child");
  });

  it("Delete on the canvas still deletes (with focus on the page body)", () => {
    useEditorStore.getState().selectNode("child");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).not.toContain("child");
  });

  it("Delete with focus on a toolbar button (outside the canvas) does nothing", () => {
    useEditorStore.getState().selectNode("child");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    const toolbar = mount('<button id="tb">Undo</button>');
    dispatchFrom(toolbar.querySelector("#tb")!, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).toContain("child");
  });

  it("Cmd+Z undoes on a Myanmar keyboard layout (key 'ယ', code 'KeyZ')", () => {
    useEditorStore.getState().selectNode("root");
    useEditorStore.getState().addChildNode("root");
    const countAfterAdd = useEditorStore.getState().nodes.length;
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "ယ", { code: "KeyZ", metaKey: true });
    expect(useEditorStore.getState().nodes.length).toBe(countAfterAdd - 1);
  });

  it("Ctrl+Y redoes", () => {
    useEditorStore.getState().addChildNode("root");
    const countAfterAdd = useEditorStore.getState().nodes.length;
    useEditorStore.getState().undo();
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "y", { code: "KeyY", ctrlKey: true });
    expect(useEditorStore.getState().nodes.length).toBe(countAfterAdd);
  });

  it("Shift+Tab does not add a child and leaves the browser's focus move alone", () => {
    useEditorStore.getState().selectNode("root");
    const before = useEditorStore.getState().nodes.length;
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    expect(useEditorStore.getState().nodes.length).toBe(before);
    expect(event.defaultPrevented).toBe(false);
  });

  it("Tab adds a child when focus is on the page (e.g. after clicking a toolbar button that kept focus off itself)", () => {
    useEditorStore.getState().selectNode("root");
    const before = useEditorStore.getState().nodes.length;
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "Tab");
    expect(useEditorStore.getState().nodes.length).toBe(before + 1);
  });

  it("Enter during IME composition is ignored", () => {
    useEditorStore.getState().selectNode("child");
    const before = useEditorStore.getState().nodes.length;
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "Enter", { isComposing: true });
    dispatchFrom(document.body, "Process", { keyCode: 229 });
    expect(useEditorStore.getState().nodes.length).toBe(before);
  });

  it("'?' opens the shortcuts dialog, even on a view-only map", () => {
    useEditorStore.setState({ readOnly: true });
    const listener = vi.fn();
    window.addEventListener("mindmap:open-shortcuts", listener);
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "?", { shiftKey: true, code: "Slash" });
    window.removeEventListener("mindmap:open-shortcuts", listener);
    useEditorStore.setState({ readOnly: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("Delete does nothing when the selected idea is hidden inside a collapsed branch", () => {
    useEditorStore.getState().selectNode("child");
    useEditorStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.id === "root" ? { ...n, data: { ...n.data, collapsed: true } } : n)),
    }));
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    dispatchFrom(document.body, "Delete");
    expect(useEditorStore.getState().nodes.map((n) => n.id)).toContain("child");
  });
});

// 2b-1: Enter / F2 on a selected link opens its label for typing.
describe("useKeyboardShortcuts (link labels)", () => {
  beforeEach(() => {
    load(
      [makeNode("a", 0, 0), makeNode("b", 300, 0)],
      [{ id: "e_a_b", type: "mindmapEdge", source: "a", target: "b", data: { kind: "link" } }],
    );
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function editRequests(press: () => void) {
    const seen: string[] = [];
    const listener = (e: Event) => seen.push((e as CustomEvent<string>).detail);
    window.addEventListener("mindmap:edit-link-label", listener);
    press();
    window.removeEventListener("mindmap:edit-link-label", listener);
    return seen;
  }

  it("Enter and F2 on a selected link ask to edit its label, and add no idea", () => {
    useEditorStore.getState().selectEdge("e_a_b");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    expect(editRequests(() => dispatchKey("Enter"))).toEqual(["e_a_b"]);
    expect(editRequests(() => dispatchKey("F2"))).toEqual(["e_a_b"]);
    expect(useEditorStore.getState().nodes).toHaveLength(2);
  });

  it("not with a modifier, not during IME composition, not on a view-only map, and not for an idea", () => {
    useEditorStore.getState().selectEdge("e_a_b");
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    expect(editRequests(() => dispatchKey("Enter", { shiftKey: true }))).toEqual([]);
    expect(editRequests(() => dispatchKey("Enter", { isComposing: true }))).toEqual([]);
    useEditorStore.setState({ readOnly: true });
    expect(editRequests(() => dispatchKey("Enter"))).toEqual([]);
    useEditorStore.setState({ readOnly: false });
    useEditorStore.getState().selectNode("a");
    expect(editRequests(() => dispatchKey("Enter"))).toEqual([]);
    expect(useEditorStore.getState().nodes).toHaveLength(3); // Enter on an idea still adds a sibling
  });
});
