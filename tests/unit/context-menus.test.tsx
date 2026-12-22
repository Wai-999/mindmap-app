import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { createRequire } from "node:module";
import { useState } from "react";

import { CanvasContextMenu, resolveMenuTarget } from "@/components/editor/canvas-context-menu";
import { LinkBar } from "@/components/editor/edges/link-bar";
import { useClipboard } from "@/components/editor/keyboard/use-clipboard";
import { CLIPBOARD_MIME } from "@/lib/mindmap/clipboard";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

function node(id: string, label = id, x = 0): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y: 0 }, data: { label } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function load(nodes: MindmapNode[], edges: MindmapEdge[], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "Test", nodes, edges, updatedAt: new Date().toISOString(), readOnly });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();

// The real canvas's DOM, reduced to what the menu looks at: ideas, the pane, a text
// box, and canvas controls.
function Canvas() {
  const ids = useEditorStore((s) => s.nodes).map((n) => n.id);
  return (
    <ReactFlowProvider>
      <CanvasContextMenu endpoint="/api/mindmaps/m1">
        <div className="react-flow__pane" data-testid="pane">
          {ids.map((id) => (
            <div key={id} className="react-flow__node" data-id={id} data-testid={`node-${id}`}>
              <span>{id}</span>
            </div>
          ))}
          <textarea data-testid="typing" />
          <div className="react-flow__panel">
            <button type="button">Zoom in</button>
          </div>
        </div>
      </CanvasContextMenu>
    </ReactFlowProvider>
  );
}

function rightClick(el: Element, at = { clientX: 300, clientY: 200 }) {
  let event!: MouseEvent;
  act(() => {
    event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...at });
    el.dispatchEvent(event);
  });
  return event;
}
const items = () => screen.queryAllByRole("menuitem").map((i) => i.textContent?.replace(/\s+/g, " ").trim());
function pick(name: RegExp) {
  act(() => fireEvent.click(screen.getByRole("menuitem", { name })));
}

beforeEach(() => {
  toastMock.mockReset();
  toastMock.error.mockReset();
  useEditorStore.setState({ copiedStyle: null });
  load([node("a", "Exams"), node("b", "Grammar", 200), node("c", "Vocab", 400)], [branch("a", "b")]);
});
afterEach(cleanup);

describe("resolveMenuTarget", () => {
  it("an idea, a selection it belongs to, empty canvas, or nothing on the canvas controls", () => {
    document.body.innerHTML =
      '<div class="react-flow__node" data-id="a"><b id="in-a">x</b></div><div class="react-flow__panel"><i id="zoom"></i></div><p id="pane"></p>';
    const at = { x: 1, y: 2 };
    expect(resolveMenuTarget(document.getElementById("in-a")!, [], at)).toEqual({ kind: "idea", id: "a" });
    expect(resolveMenuTarget(document.getElementById("in-a")!, ["a"], at)).toEqual({ kind: "idea", id: "a" });
    expect(resolveMenuTarget(document.getElementById("in-a")!, ["a", "b"], at)).toEqual({ kind: "selection", count: 2 });
    // An idea outside the selection is about that idea alone.
    expect(resolveMenuTarget(document.getElementById("in-a")!, ["b", "c"], at)).toEqual({ kind: "idea", id: "a" });
    expect(resolveMenuTarget(document.getElementById("zoom")!, [], at)).toBeNull();
    expect(resolveMenuTarget(document.getElementById("pane")!, [], at)).toEqual({ kind: "canvas", at });
    document.body.innerHTML = "";
  });
});

describe("idea menu", () => {
  it("a resized idea offers Fit to text, which lets it wrap its text again (one undo)", () => {
    useEditorStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.id === "b" ? { ...n, width: 320, height: 90, data: { ...n.data, fontSize: 30 } } : n)),
    }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(items()).toContain("Fit to text");
    pick(/Fit to text/);
    const b = st().nodes.find((n) => n.id === "b")!;
    expect([b.width, b.height, b.data.fontSize]).toEqual([undefined, undefined, 30]);
    act(() => st().undo());
    const back = st().nodes.find((n) => n.id === "b")!;
    expect([back.width, back.height]).toEqual([320, 90]);
  });

  it("no Fit to text on a view-only map", () => {
    load([{ ...node("a", "Exams"), width: 320, height: 90 }], [], true);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    expect(items()).toContain("Focus on branch");
    expect(items()).not.toContain("Fit to text");
  });

  it("no Fit to text on an idea that wraps its text already, or on a sticky", () => {
    useEditorStore.setState((s) => ({
      nodes: s.nodes.map((n) => (n.id === "c" ? { ...n, width: 180, height: 180, data: { ...n.data, sticky: true } } : n)),
    }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    expect(items()).not.toContain("Fit to text");
    act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }));
    cleanup();
    render(<Canvas />);
    rightClick(screen.getByTestId("node-c"));
    expect(items()).not.toContain("Fit to text");
  });

  it("selects the idea and offers its actions, with the keys that do the same", () => {
    render(<Canvas />);
    const e = rightClick(screen.getByTestId("node-b"));
    expect(e.defaultPrevented).toBe(true); // ours, not the browser's
    expect(st().selectedNodeIds).toEqual(["b"]);
    expect(screen.getByText("Grammar")).toBeTruthy(); // the menu's heading
    expect(items()).toEqual([
      "Add child Tab",
      "Add sibling Enter",
      "Connect to… L",
      "Focus on branch",
      "Detach from parent",
      "Cut Ctrl+X",
      "Copy Ctrl+C",
      "Paste Ctrl+V",
      "Duplicate Ctrl+D",
      "Copy style Ctrl+Alt+C",
      "Paste style Ctrl+Alt+V",
      "Lock",
      "Bring to front",
      "Send to back",
      "Details",
      "Delete Del",
    ]);
  });

  it("each entry does what its key or button does", () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    pick(/Add child/);
    expect(st().edges.filter((e) => e.source === "b")).toHaveLength(1);

    rightClick(screen.getByTestId("node-a"));
    pick(/Connect to…/);
    expect(st().connectFromId).toBe("a");
    act(() => st().cancelConnecting());

    rightClick(screen.getByTestId("node-b"));
    pick(/Details/);
    expect(st().inspectorNodeId).toBe("b");

    rightClick(screen.getByTestId("node-a"));
    pick(/Focus on branch/);
    expect(st().focusedNodeId).toBe("a");
  });

  it("detach only with a parent; 'keep its ideas' only with children; delete has Undo", () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    expect(items()).not.toContain("Detach from parent");
    expect(items()).toContain("Delete, keep its ideas Ctrl+Del");
    act(() => fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }));

    rightClick(screen.getByTestId("node-b"));
    expect(items()).not.toContain("Delete, keep its ideas Ctrl+Del");
    pick(/Detach from parent/);
    expect(st().edges.some((e) => e.target === "b")).toBe(false);
    expect(toastMock).toHaveBeenCalledWith("Detached — it's a main idea now", expect.anything());

    rightClick(screen.getByTestId("node-c"));
    pick(/^Delete/);
    expect(st().nodes.some((n) => n.id === "c")).toBe(false);
    expect(toastMock).toHaveBeenLastCalledWith("Idea deleted", expect.anything());
    act(() => st().undo());
    expect(st().nodes.some((n) => n.id === "c")).toBe(true);
  });

  it("view-only: only what doesn't change the map", () => {
    load([node("a", "Exams"), node("b", "Grammar", 200)], [branch("a", "b")], true);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(items()).toEqual(["Focus on branch", "Copy Ctrl+C", "Details"]);
  });
});

describe("lock and layers (3-1)", () => {
  it("Lock, then the menu offers Unlock — and no Cut, Fit to text or Delete until then", () => {
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "b" ? { ...n, width: 320, height: 90 } : n)) }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    pick(/^Lock$/);
    expect(st().nodes.find((n) => n.id === "b")!.data.locked).toBe(true);

    rightClick(screen.getByTestId("node-b"));
    const list = items();
    expect(list).toContain("Unlock");
    for (const gone of ["Cut Ctrl+X", "Fit to text", "Delete Del", "Delete, keep its ideas Ctrl+Del"]) expect(list).not.toContain(gone);
    expect(list).toContain("Copy Ctrl+C");
    pick(/^Unlock$/);
    expect("locked" in st().nodes.find((n) => n.id === "b")!.data).toBe(false);
  });

  it("Bring to front / Send to back, greyed when already so", () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    pick(/Bring to front/);
    expect(st().nodes.find((n) => n.id === "a")!.zIndex).toBe(1);
    rightClick(screen.getByTestId("node-a"));
    expect(screen.getByRole("menuitem", { name: /Bring to front/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("menuitem", { name: /Send to back/ }).getAttribute("aria-disabled")).toBeNull();
    pick(/Send to back/);
    expect(st().nodes.find((n) => n.id === "a")!.zIndex).toBe(-1);
    rightClick(screen.getByTestId("node-a"));
    expect(screen.getByRole("menuitem", { name: /Send to back/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("menuitem", { name: /Bring to front/ }).getAttribute("aria-disabled")).toBeNull();
  });

  it("a selection: Lock locks them all; Unlock only once all are locked", () => {
    st().setSelectedNodeIds(["a", "c"]);
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "a" ? { ...n, data: { ...n.data, locked: true } } : n)) }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-c"));
    pick(/^Lock$/);
    expect(st().nodes.filter((n) => n.data.locked).map((n) => n.id)).toEqual(["a", "c"]);
    rightClick(screen.getByTestId("node-c"));
    pick(/^Unlock$/);
    expect(st().nodes.some((n) => n.data.locked)).toBe(false);
  });

  it("view-only: none of them", () => {
    load([node("a", "Exams")], [], true);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    for (const gone of ["Lock", "Unlock", "Bring to front", "Send to back"]) expect(items()).not.toContain(gone);
  });
});

describe("selection menu", () => {
  it("right-clicking one of several selected ideas keeps them all and acts on all", () => {
    act(() => useEditorStore.setState({ selectedNodeIds: ["b", "c"], selectedNodeId: "c" }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(st().selectedNodeIds).toEqual(["b", "c"]);
    expect(screen.getByText("2 ideas selected")).toBeTruthy();
    expect(items()).toEqual([
      "Connect selected L",
      "Arrange",
      "Cut Ctrl+X",
      "Copy Ctrl+C",
      "Duplicate Ctrl+D",
      "Paste style Ctrl+Alt+V",
      "Lock",
      "Bring to front",
      "Send to back",
      "Delete selected Del",
    ]);
    pick(/Connect selected/);
    expect(st().edges.some((e) => e.data?.kind === "link")).toBe(true);

    act(() => useEditorStore.setState({ selectedNodeIds: ["b", "c"], selectedNodeId: "c", selectedEdgeId: null }));
    rightClick(screen.getByTestId("node-c"));
    pick(/Delete selected/);
    expect(st().nodes.map((n) => n.id)).toEqual(["a"]);
    expect(toastMock).toHaveBeenLastCalledWith("2 ideas deleted", expect.anything());
  });
});

describe("canvas menu", () => {
  it("new idea, text or sticky note right where you clicked; select all; fit", () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("pane"), { clientX: 640, clientY: 480 });
    expect(items()).toEqual(["New idea here", "Text here", "Sticky note here", "Paste here Ctrl+V", "Select all Ctrl+A", "Fit to content Shift+1"]);
    pick(/New idea here/);
    const added = st().nodes.at(-1)!;
    expect(added.id).not.toMatch(/^[abc]$/);
    expect(added.position.x).toBeLessThan(640);
    expect(added.position.x).toBeGreaterThan(400);
    expect(st().editingNodeId).toBe(added.id);

    rightClick(screen.getByTestId("pane"));
    pick(/Select all/);
    expect(st().selectedNodeIds).toHaveLength(4);
  });

  it("view-only: select all and fit only", () => {
    load([node("a")], [], true);
    render(<Canvas />);
    rightClick(screen.getByTestId("pane"));
    expect(items()).toEqual(["Select all Ctrl+A", "Fit to content Shift+1"]);
  });
});

describe("where the canvas menu doesn't open", () => {
  it("a text box keeps the system menu (nothing prevented, no canvas menu)", () => {
    render(<Canvas />);
    const e = rightClick(screen.getByTestId("typing"));
    expect(e.defaultPrevented).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("canvas controls get no menu at all", () => {
    render(<Canvas />);
    const e = rightClick(screen.getByRole("button", { name: "Zoom in" }));
    expect(e.defaultPrevented).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("while picking what to link to, a right-click calls that off instead", () => {
    act(() => {
      st().selectNode("a");
      st().startConnecting("a");
    });
    render(<Canvas />);
    rightClick(screen.getByTestId("node-c"));
    expect(st().connectFromId).toBeNull();
    expect(st().edges.some((e) => e.data?.kind === "link")).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("Cut / Copy / Paste from the menu", () => {
  const clipboard = { text: "", writeText: vi.fn(), readText: vi.fn() };
  beforeEach(() => {
    clipboard.text = "";
    clipboard.writeText.mockReset().mockImplementation(async (t: string) => void (clipboard.text = t));
    clipboard.readText.mockReset().mockImplementation(async () => clipboard.text);
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  });

  it("copy then paste here gives the ideas back (with their branch, as they were) at that spot", async () => {
    // A colour plain text can't carry: only the app's own copy brings it back.
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "a" ? { ...n, data: { ...n.data, color: "#e11d48" } } : n)) }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-a"));
    pick(/^Copy Ctrl/);
    expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("Exams"));
    const before = st().nodes.length;

    rightClick(screen.getByTestId("pane"), { clientX: 900, clientY: 700 });
    pick(/Paste here/);
    await waitFor(() => expect(st().nodes.length).toBe(before + 2)); // Exams + Grammar
    const pasted = st().nodes.slice(before);
    expect(pasted.map((n) => n.data.label)).toEqual(["Exams", "Grammar"]);
    expect(pasted[0].data.color).toBe("#e11d48");
    expect(Math.min(...pasted.map((n) => n.position.x))).toBeGreaterThan(600);
  });

  it("cut removes the idea with Undo; text from elsewhere pastes as ideas under the idea", async () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("node-c"));
    pick(/^Cut/);
    expect(st().nodes.some((n) => n.id === "c")).toBe(false);
    expect(toastMock).toHaveBeenCalledWith("Idea cut", expect.anything());

    clipboard.text = "- One\n- Two";
    rightClick(screen.getByTestId("node-a"));
    pick(/^Paste Ctrl/);
    await waitFor(() => expect(st().edges.filter((e) => e.source === "a")).toHaveLength(3));
  });

  it("cutting a selection with locked ideas in it: they're copied and stay; the rest is cut (3-1)", () => {
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "c" ? { ...n, data: { ...n.data, locked: true } } : n)) }));
    st().setSelectedNodeIds(["b", "c"]);
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    pick(/^Cut/);
    expect(st().nodes.map((n) => n.id)).toEqual(["a", "c"]);
    expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("Vocab"));
    expect(toastMock).toHaveBeenLastCalledWith("Idea cut · 1 locked idea stayed", expect.anything());

    st().setSelectedNodeIds(["c"]);
    rightClick(screen.getByTestId("node-c"));
    expect(items()).not.toContain("Cut Ctrl+X"); // a locked idea alone: no Cut on offer
  });

  it("cutting a locked idea with its branch (the key): copied, and nothing leaves — its ideas stay with it", () => {
    load([node("a", "Exams"), { ...node("b", "Grammar", 200), data: { label: "Grammar", locked: true } }, node("c", "Vocab", 400)], [branch("a", "b"), branch("b", "c")]);
    st().setSelectedNodeIds(["b"]);
    renderHook(() => useClipboard("/api/mindmaps/m1"));
    const data = new Map<string, string>();
    const cut = new Event("cut", { bubbles: true, cancelable: true });
    Object.defineProperty(cut, "clipboardData", { value: { setData: (k: string, v: string) => data.set(k, v) } });
    act(() => void document.body.dispatchEvent(cut));
    expect(data.get("text/plain")).toContain("Vocab"); // its branch, copied
    expect(st().nodes.map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(toastMock).toHaveBeenLastCalledWith("Copied — it's locked, so it stays");
  });

  it("when the clipboard can't be read, says to use the key", async () => {
    clipboard.readText.mockRejectedValue(new Error("denied"));
    render(<Canvas />);
    rightClick(screen.getByTestId("pane"));
    pick(/Paste here/);
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.stringMatching(/press Ctrl\+V to paste/)));
  });

  it("uses the browser's own copy when it fires (app format kept), even with focus in the menu", () => {
    renderHook(() => useClipboard("/api/mindmaps/m1"));
    const data = new Map<string, string>();
    const exec = vi.fn((type: string) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "clipboardData", { value: { setData: (k: string, v: string) => data.set(k, v) } });
      document.activeElement!.dispatchEvent(ev); // the focused menu item
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true });
    try {
      render(<Canvas />);
      rightClick(screen.getByTestId("node-a"));
      act(() => screen.getAllByRole("menuitem")[0].focus());
      pick(/^Copy Ctrl/);
      expect(exec).toHaveBeenCalledWith("copy");
      expect(data.has(CLIPBOARD_MIME)).toBe(true); // the app's own format, not just text
      expect(data.get("text/plain")).toContain("Exams");
      expect(clipboard.writeText).not.toHaveBeenCalled(); // no fallback needed
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });
});

describe("a link's right-click menu", () => {
  // The edge owns the open state; the menu closes itself after a choice.
  function Bar({ rightClick, onEditLabel }: { rightClick: boolean; onEditLabel: () => void }) {
    const [open, setOpen] = useState(true);
    return (
      <LinkBar
        edgeId="e_l"
        source="a"
        target="c"
        data={{ kind: "link" }}
        menuOpen={open}
        menuFromRightClick={rightClick}
        onMenuOpenChange={setOpen}
        onEditLabel={onEditLabel}
      />
    );
  }
  beforeEach(() =>
    load([node("a", "Exams"), node("c", "Vocab", 400)], [{ id: "e_l", type: "mindmapEdge", source: "a", target: "c", data: { kind: "link" } }]),
  );

  it("from the Branch button: only the ways to make a branch", () => {
    render(<Bar rightClick={false} onEditLabel={vi.fn()} />);
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByRole("menuitem", { name: /Add label/ })).toBeNull();
  });

  it("from a right-click: Add label opens the label box once the menu lets go of focus", async () => {
    const onEditLabel = vi.fn();
    render(<Bar rightClick onEditLabel={onEditLabel} />);
    pick(/Add label/);
    expect(onEditLabel).not.toHaveBeenCalled(); // not while the menu still holds focus
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(onEditLabel).toHaveBeenCalledTimes(1));
  });

  it("from a right-click: Remove connection, with Undo", () => {
    render(<Bar rightClick onEditLabel={vi.fn()} />);
    pick(/Remove connection/);
    expect(st().edges).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith("Connection removed", expect.anything());
  });
});

describe("desktop: right-click menu for text", () => {
  const require = createRequire(import.meta.url);
  const { textMenuTemplate } = require("../../electron/desktop-utils.js") as {
    textMenuTemplate: (p: unknown) => { role?: string; type?: string; enabled?: boolean }[] | null;
  };

  it("Edit actions in a text box, Copy on selected text, nothing elsewhere", () => {
    const edit = textMenuTemplate({ isEditable: true, editFlags: { canUndo: false, canRedo: false, canCut: true, canCopy: true, canPaste: true, canSelectAll: true } })!;
    expect(edit.map((i) => i.role ?? i.type)).toEqual(["undo", "redo", "separator", "cut", "copy", "paste", "separator", "selectAll"]);
    expect(edit.find((i) => i.role === "undo")!.enabled).toBe(false);
    expect(edit.find((i) => i.role === "paste")!.enabled).toBe(true);
    expect(textMenuTemplate({ isEditable: false, selectionText: "ပြီးရင် then", editFlags: {} })).toEqual([{ role: "copy", enabled: true }]);
    expect(textMenuTemplate({ isEditable: false, selectionText: "  ", editFlags: {} })).toBeNull();
    expect(textMenuTemplate({ isEditable: false, editFlags: {} })).toBeNull();
  });
});
