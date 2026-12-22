import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useSpacePan, ZOOM_TO_EVENT } from "@/components/editor/use-canvas-view";
import { LayoutMenu, setAllCollapsedWithUndo } from "@/components/editor/toolbar/layout-menu";
import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { collapseAllIds, expandAllIds } from "@/lib/mindmap/collapse-all";
import { parseSavedView, readSavedView, saveView, viewKey, viewShowsAny } from "@/lib/mindmap/viewport-memory";
import { shiftKeyLabel } from "@/components/editor/keyboard/use-clipboard";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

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

function node(id: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id, ...data } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function link(source: string, target: string): MindmapEdge {
  return { id: `l_${source}_${target}`, type: "mindmapEdge", source, target, data: { kind: "link" } } as MindmapEdge;
}
function load(nodes: MindmapNode[], edges: MindmapEdge[] = [], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "t", nodes, edges, updatedAt: new Date().toISOString(), readOnly });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();
const collapsed = () => st().nodes.filter((n) => n.data.collapsed).map((n) => n.id).sort();

// r1 → a → a1 → a2, r1 → b (a leaf, with a link to c), r2 (a second main idea) → c → c1.
const MAP_NODES = () => ["r1", "a", "a1", "a2", "b", "r2", "c", "c1"].map((id) => node(id));
const MAP_EDGES = () => [
  branch("r1", "a"),
  branch("a", "a1"),
  branch("a1", "a2"),
  branch("r1", "b"),
  branch("r2", "c"),
  branch("c", "c1"),
  link("b", "c"),
];

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("remembering the view (rules)", () => {
  it("reads only a well-formed view within the canvas's zoom", () => {
    expect(parseSavedView('{"x":-120.5,"y":40,"zoom":0.8}')).toEqual({ x: -120.5, y: 40, zoom: 0.8 });
    expect(parseSavedView('{"x":0,"y":0,"zoom":0.1}')?.zoom).toBe(0.1);
    expect(parseSavedView('{"x":0,"y":0,"zoom":2}')?.zoom).toBe(2);
    for (const bad of [null, "", "{", "null", "[]", '"x"', '{"x":0,"y":0}', '{"x":"0","y":0,"zoom":1}', '{"x":0,"y":0,"zoom":0.05}', '{"x":0,"y":0,"zoom":3}', '{"x":1e999,"y":0,"zoom":1}'])
      expect(parseSavedView(bad)).toBeNull();
  });

  it("each map keeps its own view on this device, rounded", () => {
    saveView("m1", { x: -120.04, y: 33.36, zoom: 0.812345 });
    saveView("m2", { x: 5, y: 6, zoom: 1 });
    expect(localStorage.getItem(viewKey("m1"))).toBe('{"x":-120,"y":33.4,"zoom":0.8123}');
    expect(readSavedView("m1")).toEqual({ x: -120, y: 33.4, zoom: 0.8123 });
    expect(readSavedView("m2")).toEqual({ x: 5, y: 6, zoom: 1 });
    expect(readSavedView("m3")).toBeNull();
    // The key is a promise to the next version: views saved now must still be found.
    expect(viewKey("m1")).toBe("mindmap:view:m1");
  });

  it("blocked storage: nothing remembered, nothing breaks", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(readSavedView("m1")).toBeNull();
    expect(() => saveView("m1", { x: 0, y: 0, zoom: 1 })).not.toThrow();
  });

  it("a view still counts if any part of any idea shows in it", () => {
    const pane = { width: 800, height: 600 };
    const at = (x: number, y: number) => [{ x, y, width: 100, height: 40 }];
    const home = { x: 0, y: 0, zoom: 1 };
    expect(viewShowsAny(home, pane, at(100, 100))).toBe(true);
    expect(viewShowsAny(home, pane, at(-99, -39))).toBe(true); // a corner pokes in
    expect(viewShowsAny(home, pane, at(-100, 100))).toBe(false); // ends exactly at the left edge
    expect(viewShowsAny(home, pane, at(800, 100))).toBe(false); // starts exactly at the right edge
    expect(viewShowsAny(home, pane, at(100, 600))).toBe(false);
    expect(viewShowsAny(home, pane, at(100, -40))).toBe(false);
    expect(viewShowsAny(home, pane, [...at(5000, 0), ...at(10, 10)])).toBe(true);
    // Moved and zoomed: the pane shows canvas x 1000–1800 at zoom 0.5 → 1000…2600.
    expect(viewShowsAny({ x: -500, y: 0, zoom: 0.5 }, pane, at(2500, 0))).toBe(true);
    expect(viewShowsAny({ x: -500, y: 0, zoom: 0.5 }, pane, at(800, 0))).toBe(false);
    // A pane not laid out yet shows nothing — not even an idea across its corner.
    expect(viewShowsAny(home, { width: 0, height: 0 }, at(-50, -20))).toBe(false);
    expect(viewShowsAny(home, { width: 0, height: 600 }, at(-50, 100))).toBe(false);
  });
});

describe("Expand all / Collapse all (rules)", () => {
  it("Collapse all closes every idea with ideas under it, except the main ideas", () => {
    expect(collapseAllIds(MAP_NODES(), MAP_EDGES(), null).sort()).toEqual(["a", "a1", "c"]);
  });

  it("skips ones already closed; a link doesn't make an idea a branch", () => {
    const nodes = MAP_NODES().map((n) => (n.id === "a" ? { ...n, data: { ...n.data, collapsed: true } } : n));
    expect(collapseAllIds(nodes, MAP_EDGES(), null).sort()).toEqual(["a1", "c"]);
  });

  it("in focus mode only the focused branch, which itself stays open", () => {
    expect(collapseAllIds(MAP_NODES(), MAP_EDGES(), "a")).toEqual(["a1"]);
    expect(collapseAllIds(MAP_NODES(), MAP_EDGES(), "c")).toEqual([]);
  });

  it("Expand all opens every closed idea — in focus mode, inside the branch", () => {
    const nodes = MAP_NODES().map((n) => (["a1", "c", "r2"].includes(n.id) ? { ...n, data: { ...n.data, collapsed: true } } : n));
    expect(expandAllIds(nodes, MAP_EDGES(), null).sort()).toEqual(["a1", "c", "r2"]);
    expect(expandAllIds(nodes, MAP_EDGES(), "a")).toEqual(["a1"]);
    expect(expandAllIds(MAP_NODES(), MAP_EDGES(), null)).toEqual([]);
  });
});

describe("Expand all / Collapse all (store and toast)", () => {
  beforeEach(() => {
    load(MAP_NODES(), MAP_EDGES());
    toastMock.mockReset();
  });
  const undoFromToast = () => act(() => (toastMock.mock.calls.at(-1)![1] as { action: { onClick: () => void } }).action.onClick());

  it("Collapse all: a toast whose Undo opens exactly what it closed", () => {
    act(() => st().toggleCollapsed("c")); // closed by hand before
    act(() => setAllCollapsedWithUndo(true));
    expect(collapsed()).toEqual(["a", "a1", "c"]);
    expect(toastMock).toHaveBeenLastCalledWith("2 branches collapsed", expect.anything());
    undoFromToast();
    expect(collapsed()).toEqual(["c"]);
  });

  it("Expand all: the same, the other way; one branch reads as one", () => {
    act(() => st().toggleCollapsed("a1"));
    act(() => setAllCollapsedWithUndo(false));
    expect(collapsed()).toEqual([]);
    expect(toastMock).toHaveBeenLastCalledWith("1 branch expanded", expect.anything());
    undoFromToast();
    expect(collapsed()).toEqual(["a1"]);
  });

  it("not an undo step (Undo keeps the current collapse state), like one toggle", () => {
    act(() => setAllCollapsedWithUndo(true));
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(st().dirty).toBe(true);
  });

  it("nothing to do: no change, no toast", () => {
    act(() => setAllCollapsedWithUndo(false));
    expect(toastMock).not.toHaveBeenCalled();
    expect(st().setCollapsed(["b", "r1"], false)).toBe(0); // a leaf; already open
    expect(st().dirty).toBe(false);
    act(() => st().toggleCollapsed("c"));
    expect(st().setCollapsed(["a", "c"], true)).toBe(1); // c was already closed
  });

  it("selected ideas that end up inside a closed branch are let go", () => {
    st().setSelectedNodeIds(["b", "a2"]);
    act(() => setAllCollapsedWithUndo(true));
    expect(st().selectedNodeIds).toEqual(["b"]);
    expect(st().selectedNodeId).toBe("b");
    st().setSelectedNodeIds(["a"]);
    act(() => setAllCollapsedWithUndo(false));
    expect(st().selectedNodeIds).toEqual(["a"]);
  });

  it("works on a view-only map (locally)", () => {
    load(MAP_NODES(), MAP_EDGES(), true);
    act(() => setAllCollapsedWithUndo(true));
    expect(collapsed()).toEqual(["a", "a1", "c"]);
  });
});

describe("Expand all / Collapse all (Tidy menu)", () => {
  const openMenu = () => act(() => fireEvent.keyDown(screen.getByRole("button", { name: "Tidy layout" }), { key: "Enter" }));
  const item = (name: string) => screen.getByRole("menuitem", { name });
  const renderMenu = () =>
    render(
      <ReactFlowProvider>
        <LayoutMenu />
      </ReactFlowProvider>,
    );

  it("offers what applies, and does it", () => {
    load(MAP_NODES(), MAP_EDGES());
    renderMenu();
    openMenu();
    expect(item("Expand all").getAttribute("aria-disabled")).toBe("true");
    act(() => fireEvent.click(item("Collapse all")));
    expect(collapsed()).toEqual(["a", "a1", "c"]);
    openMenu();
    expect(item("Collapse all").getAttribute("aria-disabled")).toBe("true");
    act(() => fireEvent.click(item("Expand all")));
    expect(collapsed()).toEqual([]);
  });

  it("in focus mode, only the focused branch", () => {
    load(MAP_NODES(), MAP_EDGES());
    st().setFocusedNode("a");
    renderMenu();
    openMenu();
    act(() => fireEvent.click(item("Collapse all")));
    expect(collapsed()).toEqual(["a1"]);
  });
});

describe("⇧1 / ⇧2", () => {
  let zoomTo: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    load(MAP_NODES(), MAP_EDGES());
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    zoomTo = vi.fn();
    window.addEventListener(ZOOM_TO_EVENT, (e) => zoomTo((e as CustomEvent).detail));
  });
  const press = (opts: KeyboardEventInit, target: EventTarget = window) => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, shiftKey: true, ...opts });
    act(() => void target.dispatchEvent(e));
    return e;
  };

  it("Shift+1 shows everything — any keyboard layout", () => {
    expect(press({ key: "!", code: "Digit1" }).defaultPrevented).toBe(true);
    press({ key: "ဍ", code: "Digit1" }); // Myanmar layout
    expect(zoomTo.mock.calls).toEqual([[null], [null]]);
  });

  it("Shift+2 zooms to the selected ideas that are showing", () => {
    st().setSelectedNodeIds(["b", "c"]);
    expect(press({ key: "@", code: "Digit2" }).defaultPrevented).toBe(true);
    expect(zoomTo).toHaveBeenLastCalledWith(["b", "c"]);
    act(() => st().toggleCollapsed("r2"));
    press({ key: "@", code: "Digit2" });
    expect(zoomTo).toHaveBeenLastCalledWith(["b"]);
  });

  it("Shift+2 with a link selected zooms to its two ends — the ones showing", () => {
    st().selectEdge("l_b_c");
    press({ key: "@", code: "Digit2" });
    expect(zoomTo).toHaveBeenLastCalledWith(["b", "c"]);
    act(() => st().toggleCollapsed("r2")); // c now inside a closed branch
    press({ key: "@", code: "Digit2" });
    expect(zoomTo).toHaveBeenLastCalledWith(["b"]);
  });

  it("Shift+2 with nothing showing selected leaves the key alone", () => {
    expect(press({ key: "@", code: "Digit2" }).defaultPrevented).toBe(false);
    st().setSelectedNodeIds(["a2"]);
    act(() => st().toggleCollapsed("a"));
    expect(press({ key: "@", code: "Digit2" }).defaultPrevented).toBe(false);
    expect(zoomTo).not.toHaveBeenCalled();
  });

  it("also on a view-only map", () => {
    load(MAP_NODES(), MAP_EDGES(), true);
    press({ key: "!", code: "Digit1" });
    expect(zoomTo).toHaveBeenCalledWith(null);
  });

  it("not while typing, with ⌘/Ctrl/Alt, without Shift, in a menu, or while composing", () => {
    // Typing an idea's text happens inside the canvas: Shift+1 there types "!".
    const flow = document.body.appendChild(Object.assign(document.createElement("div"), { className: "react-flow" }));
    const labelEditor = flow.appendChild(document.createElement("div"));
    Object.defineProperty(labelEditor, "isContentEditable", { value: true });
    expect(press({ key: "!", code: "Digit1" }, labelEditor).defaultPrevented).toBe(false);
    expect(press({ key: "@", code: "Digit2" }, flow.appendChild(document.createElement("textarea"))).defaultPrevented).toBe(false);
    // A focused button outside the canvas (the dock) keeps its own keys.
    const dockButton = document.body.appendChild(document.createElement("button"));
    expect(press({ key: "!", code: "Digit1" }, dockButton).defaultPrevented).toBe(false);
    flow.remove();
    dockButton.remove();
    const box = document.body.appendChild(document.createElement("textarea"));
    const menu = document.body.appendChild(Object.assign(document.createElement("div"), { role: "menu" }));
    menu.setAttribute("role", "menu");
    const inMenu = menu.appendChild(document.createElement("button"));
    expect(press({ key: "!", code: "Digit1" }, box).defaultPrevented).toBe(false);
    press({ key: "!", code: "Digit1", metaKey: true });
    press({ key: "!", code: "Digit1", ctrlKey: true });
    press({ key: "!", code: "Digit1", altKey: true });
    press({ key: "1", code: "Digit1", shiftKey: false });
    press({ key: "!", code: "Digit1" }, inMenu);
    press({ key: "!", code: "Digit1", isComposing: true });
    press({ key: "#", code: "Digit3" });
    expect(zoomTo).not.toHaveBeenCalled();
    box.remove();
    menu.remove();
  });
});

describe("Space to pan", () => {
  const press = (type: "keydown" | "keyup", opts: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const e = new KeyboardEvent(type, { key: " ", code: "Space", bubbles: true, cancelable: true, ...opts });
    act(() => void target.dispatchEvent(e));
    return e;
  };

  it("held while Space is down on the canvas, without scrolling the page", () => {
    const { result } = renderHook(() => useSpacePan());
    expect(result.current).toBe(false);
    expect(press("keydown").defaultPrevented).toBe(true);
    expect(result.current).toBe(true);
    expect(press("keydown", { repeat: true }).defaultPrevented).toBe(true);
    expect(result.current).toBe(true);
    press("keyup");
    expect(result.current).toBe(false);
  });

  it("let go when the window loses focus mid-hold", () => {
    const { result } = renderHook(() => useSpacePan());
    press("keydown");
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(result.current).toBe(false);
  });

  it("inside the canvas too", () => {
    const flow = document.body.appendChild(Object.assign(document.createElement("div"), { className: "react-flow" }));
    const idea = flow.appendChild(document.createElement("div"));
    const { result } = renderHook(() => useSpacePan());
    press("keydown", {}, idea);
    expect(result.current).toBe(true);
    flow.remove();
  });

  it("never while typing — Shift+Space types a space too — nor on a button", () => {
    const { result } = renderHook(() => useSpacePan());
    // Typing happens inside the canvas (an idea's text, a link's label) as well as
    // outside it (dialogs, the inspector).
    const flow = document.body.appendChild(Object.assign(document.createElement("div"), { className: "react-flow" }));
    const targets: HTMLElement[] = [];
    for (const parent of [flow, document.body]) {
      const box = parent.appendChild(document.createElement("textarea"));
      const field = parent.appendChild(document.createElement("input"));
      const editable = parent.appendChild(document.createElement("div"));
      editable.contentEditable = "true";
      Object.defineProperty(editable, "isContentEditable", { value: true });
      targets.push(box, field, editable);
    }
    targets.push(document.body.appendChild(document.createElement("button")));
    for (const target of targets) {
      expect(press("keydown", {}, target).defaultPrevented).toBe(false);
      expect(press("keydown", { shiftKey: true }, target).defaultPrevented).toBe(false);
    }
    expect(result.current).toBe(false);
    for (const el of [...targets, flow]) el.remove();
  });

  it("not with another key held, while composing, or under an open dialog", () => {
    const { result } = renderHook(() => useSpacePan());
    for (const mod of ["metaKey", "ctrlKey", "altKey", "shiftKey"] as const) press("keydown", { [mod]: true });
    press("keydown", { isComposing: true });
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("aria-modal", "true");
    press("keydown");
    expect(result.current).toBe(false);
    dialog.remove();
  });
});

describe("shortcut hints", () => {
  it("⇧ on a Mac, Shift+ elsewhere", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)");
    expect(shiftKeyLabel()).toBe("⇧");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    expect(shiftKeyLabel()).toBe("Shift+");
  });
});

describe("on the canvas", () => {
  function renderCanvas() {
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <MindmapCanvas endpoint="/api/mindmaps/m1" />
        </div>
      </ReactFlowProvider>,
    );
  }
  const flow = () => document.querySelector(".react-flow")!;
  const idea = (id: string) => document.querySelector(`.react-flow__node[data-id="${id}"]`)!;
  const space = (type: "keydown" | "keyup") =>
    act(() => void document.body.dispatchEvent(new KeyboardEvent(type, { key: " ", code: "Space", bubbles: true, cancelable: true })));

  it("while Space is held, ideas stop dragging (a drag over one pans) and the cursor grabs", () => {
    load([node("a"), node("b")]);
    renderCanvas();
    expect(idea("a").classList.contains("draggable")).toBe(true);
    expect(idea("a").classList.contains("nopan")).toBe(true);
    space("keydown");
    expect(flow().classList.contains("mm-space-pan")).toBe(true);
    expect(idea("a").classList.contains("draggable")).toBe(false);
    expect(idea("a").classList.contains("nopan")).toBe(false);
    space("keyup");
    expect(flow().classList.contains("mm-space-pan")).toBe(false);
    expect(idea("a").classList.contains("draggable")).toBe(true);
  });

  it("view-only ideas never drag, Space or not", () => {
    load([node("a")], [], true);
    renderCanvas();
    expect(idea("a").classList.contains("draggable")).toBe(false);
    space("keydown");
    expect(idea("a").classList.contains("draggable")).toBe(false);
    space("keyup");
    expect(idea("a").classList.contains("draggable")).toBe(false);
  });
});
