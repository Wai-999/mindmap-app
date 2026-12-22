import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { pastePatch, styleOf, withStyle, STYLE_KEYS_BY_KIND } from "@/lib/mindmap/copy-style";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { altModKeyLabel } from "@/components/editor/keyboard/use-clipboard";
import { CanvasContextMenu } from "@/components/editor/canvas-context-menu";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapNode, MindmapNodeData } from "@/types/mindmap";

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

// Copy Style / Paste Style (2b-11).

const card: MindmapNodeData = {
  label: "ဈေးကွက် Market",
  color: "#ef4444",
  size: "large",
  fontSize: 22,
  bold: true,
  align: "center",
  shape: "pill",
  icon: "⭐",
  note: "a note",
  task: { done: false },
};
const plainCard: MindmapNodeData = { label: "Plain" };
const sticky: MindmapNodeData = { label: "မှတ်စု Note", sticky: true, color: "#fde047", fontSize: 30, bold: false, align: "left" };
const text: MindmapNodeData = { label: "Text", textOnly: true, color: "#22c55e", textColor: "#0ea5e9", size: "small", align: "right" };
const image: MindmapNodeData = { label: "photo.png", imageOnly: true, color: "#a855f7", size: "large" };

function idea(id: string, x: number, data: Partial<MindmapNodeData> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y: 0 }, width: 100, height: 40, data: { label: id, ...data } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function load(nodes: MindmapNode[], edges: MindmapEdge[] = [], readOnly = false, id = "m1") {
  useEditorStore.getState().loadMindmap({ id, title: "Test", nodes, edges, updatedAt: new Date().toISOString(), readOnly });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();
const data = (id: string) => st().nodes.find((n) => n.id === id)!.data;
const past = () => useHistoryStore.getState().past.length;

beforeEach(() => {
  toastMock.mockReset();
  useEditorStore.setState({ copiedStyle: null });
});
afterEach(() => cleanup());

describe("what a style is", () => {
  it("a card's look: colour, size, text size, bold, alignment, shape, icon — never its text, note or task", () => {
    expect(styleOf(card)).toEqual({
      kind: "card",
      values: { color: "#ef4444", size: "large", fontSize: 22, bold: true, align: "center", shape: "pill", icon: "⭐" },
    });
  });

  it("parts left at their default are kept, so pasting puts the default back", () => {
    const { values } = styleOf(plainCard);
    expect(Object.keys(values).sort()).toEqual([...STYLE_KEYS_BY_KIND.card].sort());
    expect(Object.values(values).every((v) => v === undefined)).toBe(true);
    expect(pastePatch(styleOf(plainCard), card)).toStrictEqual({
      color: undefined,
      size: undefined,
      fontSize: undefined,
      bold: undefined,
      align: undefined,
      shape: undefined,
      icon: undefined,
    });
  });

  it("each kind's own parts", () => {
    expect(styleOf(sticky)).toEqual({ kind: "sticky", values: { color: "#fde047", fontSize: 30, bold: false, align: "left" } });
    expect(styleOf(text)).toEqual({
      kind: "text",
      values: { color: "#22c55e", textColor: "#0ea5e9", size: "small", fontSize: undefined, bold: undefined, align: "right" },
    });
    expect(styleOf(image)).toEqual({ kind: "image", values: { color: "#a855f7" } });
    expect(styleOf({ label: "f.pdf", fileOnly: true, color: "#111111" })).toEqual({ kind: "file", values: { color: "#111111" } });
  });
});

describe("pasting onto another kind", () => {
  it("card → card: only what differs", () => {
    expect(pastePatch(styleOf(card), { ...card, label: "Other", color: "#000000", icon: "🔥" })).toStrictEqual({
      color: "#ef4444",
      icon: "⭐",
    });
    expect(pastePatch(styleOf(card), { ...card, label: "Same" })).toStrictEqual({});
  });

  it("card → sticky: colour and text style; no shape, icon or S/M/L size", () => {
    expect(pastePatch(styleOf(card), sticky)).toStrictEqual({ color: "#ef4444", fontSize: 22, bold: true, align: "center" });
  });

  it("sticky → card: colour and text style; the card keeps its shape, icon and size", () => {
    expect(pastePatch(styleOf(sticky), card)).toStrictEqual({ color: "#fde047", fontSize: 30, bold: false, align: "left" });
  });

  it("text box → text box carries the text colour; a card has none, so it's left alone", () => {
    const other: MindmapNodeData = { label: "T2", textOnly: true };
    expect(pastePatch(styleOf(text), other)).toStrictEqual({ color: "#22c55e", textColor: "#0ea5e9", size: "small", align: "right" });
    expect(pastePatch(styleOf(card), text)).toStrictEqual({ color: "#ef4444", size: "large", fontSize: 22, bold: true, align: "center" });
  });

  it("pictures and files take and give only the colour (a picture's size is its width)", () => {
    expect(pastePatch(styleOf(card), image)).toStrictEqual({ color: "#ef4444" });
    expect(pastePatch(styleOf(image), card)).toStrictEqual({ color: "#a855f7" });
  });

  it("withStyle sets parts, removes defaults and keeps everything else", () => {
    const next = withStyle(card, { color: "#000000", icon: undefined });
    expect(next).toEqual({ ...card, color: "#000000", icon: undefined });
    expect("icon" in next).toBe(false);
    expect(next.note).toBe("a note");
    expect(withStyle(card, {})).toBe(card);
  });
});

describe("store", () => {
  beforeEach(() => {
    load(
      [idea("a", 0, card), idea("b", 200), idea("c", 400, sticky), idea("p", 600), idea("h", 800)],
      [branch("p", "h")],
    );
  });

  it("copies from the selected idea (the last one picked) — no undo step, nothing to save", () => {
    st().setSelectedNodeIds(["b", "a"]);
    expect(st().copyStyle()).toBe(true);
    expect(st().copiedStyle?.values.shape).toBe("pill");
    expect(past()).toBe(0);
    expect(st().dirty).toBe(false);
  });

  it("nothing selected, or the selected idea hidden in a closed branch: nothing copied", () => {
    expect(st().copyStyle()).toBe(false);
    act(() => st().toggleCollapsed("p"));
    st().selectNode("h");
    expect(st().copyStyle()).toBe(false);
    expect(st().copiedStyle).toBeNull();
  });

  it("pastes onto every selected idea in one undo step; ⌘Z puts them all back", () => {
    st().selectNode("a");
    st().copyStyle();
    st().setSelectedNodeIds(["b", "c"]);
    expect(st().pasteStyle()).toBe(2);
    expect(data("b")).toMatchObject({ label: "b", color: "#ef4444", shape: "pill", icon: "⭐", fontSize: 22, bold: true });
    expect(data("c")).toMatchObject({ label: "မှတ်စု Note", sticky: true, color: "#ef4444", fontSize: 22, bold: true, align: "center" });
    expect(data("c").shape).toBeUndefined();
    expect(past()).toBe(1);
    expect(st().dirty).toBe(true);
    act(() => st().undo());
    expect(data("b")).toEqual({ label: "b" });
    expect(data("c")).toEqual(sticky);
  });

  it("a plain look pasted onto a styled idea takes it back to the defaults", () => {
    st().selectNode("b");
    st().copyStyle();
    st().selectNode("a");
    expect(st().pasteStyle()).toBe(1);
    expect(data("a")).toEqual({ label: "ဈေးကွက် Market", note: "a note", task: { done: false } });
  });

  it("nothing different, nothing copied, view-only: no step and nothing to save", () => {
    st().selectNode("a");
    expect(st().pasteStyle()).toBe(0); // nothing copied yet
    st().copyStyle();
    expect(st().pasteStyle()).toBe(0); // onto itself
    expect(past()).toBe(0);
    expect(st().dirty).toBe(false);
    useEditorStore.setState({ readOnly: true });
    st().selectNode("b");
    expect(st().pasteStyle()).toBe(0);
    expect(data("b")).toEqual({ label: "b" });
  });

  it("an idea hidden in a closed branch isn't pasted onto", () => {
    st().selectNode("a");
    st().copyStyle();
    act(() => st().toggleCollapsed("p"));
    st().setSelectedNodeIds(["b", "h"]);
    expect(st().pasteStyle()).toBe(1);
    expect(data("h")).toEqual({ label: "h" });
  });

  it("the copied style stays when another map is opened", () => {
    st().selectNode("a");
    st().copyStyle();
    load([idea("x", 0)], [], false, "m2");
    st().selectNode("x");
    expect(st().pasteStyle()).toBe(1);
    expect(data("x").shape).toBe("pill");
  });
});

describe("keys", () => {
  function press(key: string, code: string, opts: Partial<KeyboardEventInit> = {}, target: EventTarget = document.body) {
    const event = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ctrlKey: true, altKey: true, ...opts });
    target.dispatchEvent(event);
    return event;
  }

  beforeEach(() => {
    load([idea("a", 0, card), idea("b", 200), idea("c", 400), idea("p", 600), idea("h", 800)], [branch("p", "h")]);
    vi.stubGlobal("fetch", vi.fn());
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("Ctrl+Alt+C copies, Ctrl+Alt+V pastes onto the selection", () => {
    st().selectNode("a");
    expect(press("c", "KeyC").defaultPrevented).toBe(true);
    expect(toastMock).toHaveBeenCalledWith("Style copied — select ideas and press Ctrl+Alt+V to paste it");
    st().setSelectedNodeIds(["b", "c"]);
    expect(press("v", "KeyV").defaultPrevented).toBe(true);
    expect(data("b").shape).toBe("pill");
    expect(data("c").shape).toBe("pill");
    expect(past()).toBe(1);
  });

  it("the hint reads ⌥⌘ on a Mac, Ctrl+Alt+ elsewhere", () => {
    const ua = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)");
    expect(altModKeyLabel()).toBe("⌥⌘");
    ua.mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    expect(altModKeyLabel()).toBe("Ctrl+Alt+");
    ua.mockRestore();
  });

  it("on a Mac ⌥ changes the letter (⌥⌘C is “ç”): the key's place counts", () => {
    st().selectNode("a");
    expect(press("ç", "KeyC", { ctrlKey: false, metaKey: true }).defaultPrevented).toBe(true);
    st().selectNode("b");
    expect(press("√", "KeyV", { ctrlKey: false, metaKey: true }).defaultPrevented).toBe(true);
    expect(data("b").icon).toBe("⭐");
  });

  it("nothing selected: the keys are left alone; nothing copied: says how", () => {
    expect(press("c", "KeyC").defaultPrevented).toBe(false);
    expect(press("v", "KeyV").defaultPrevented).toBe(false);
    st().selectNode("b");
    expect(press("v", "KeyV").defaultPrevented).toBe(true);
    expect(toastMock).toHaveBeenCalledWith("Copy a style first — select an idea and press Ctrl+Alt+C");
    expect(data("b")).toEqual({ label: "b" });
  });

  it("only ideas hidden in a closed branch selected: the keys are left alone", () => {
    act(() => st().toggleCollapsed("p"));
    st().selectNode("h");
    expect(press("v", "KeyV").defaultPrevented).toBe(false);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it("⌥C alone (no ⌘/Ctrl) is just typing “ç”: not Copy style", () => {
    st().selectNode("a");
    expect(press("ç", "KeyC", { ctrlKey: false }).defaultPrevented).toBe(false);
    expect(st().copiedStyle).toBeNull();
  });

  it("not while typing, not with Shift, not without Alt, not on a view-only map", () => {
    st().selectNode("a");
    const box = document.createElement("textarea");
    document.body.appendChild(box);
    expect(press("c", "KeyC", {}, box).defaultPrevented).toBe(false);
    box.remove();
    expect(press("C", "KeyC", { shiftKey: true }).defaultPrevented).toBe(false);
    expect(press("c", "KeyC", { altKey: false }).defaultPrevented).toBe(false);
    expect(st().copiedStyle).toBeNull();

    st().copyStyle();
    useEditorStore.setState({ readOnly: true });
    st().selectNode("b");
    expect(press("v", "KeyV").defaultPrevented).toBe(false);
    expect(data("b")).toEqual({ label: "b" });
  });
});

describe("right-click", () => {
  function Canvas() {
    const ids = useEditorStore((s) => s.nodes).map((n) => n.id);
    return (
      <ReactFlowProvider>
        <CanvasContextMenu endpoint="/api/mindmaps/m1">
          <div className="react-flow__pane">
            {ids.map((id) => (
              <div key={id} className="react-flow__node" data-id={id} data-testid={`node-${id}`}>
                {id}
              </div>
            ))}
          </div>
        </CanvasContextMenu>
      </ReactFlowProvider>
    );
  }
  function rightClick(el: Element) {
    act(() => {
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }));
    });
  }
  const item = (name: RegExp) => screen.getByRole("menuitem", { name });

  beforeEach(() => load([idea("a", 0, card), idea("b", 200), idea("c", 400)]));

  it("Copy style on one idea, then Paste style on another — greyed until something is copied", () => {
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(item(/Paste style/).hasAttribute("data-disabled")).toBe(true);
    act(() => fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }));

    rightClick(screen.getByTestId("node-a"));
    act(() => fireEvent.click(item(/Copy style/)));
    expect(st().copiedStyle?.kind).toBe("card");

    rightClick(screen.getByTestId("node-b"));
    expect(item(/Paste style/).hasAttribute("data-disabled")).toBe(false);
    act(() => fireEvent.click(item(/Paste style/)));
    expect(data("b").shape).toBe("pill");
  });

  it("several selected: Paste style onto all of them, one undo step", () => {
    st().selectNode("a");
    st().copyStyle();
    act(() => useEditorStore.setState({ selectedNodeIds: ["b", "c"], selectedNodeId: "c" }));
    render(<Canvas />);
    rightClick(screen.getByTestId("node-b"));
    expect(screen.queryByRole("menuitem", { name: /Copy style/ })).toBeNull();
    act(() => fireEvent.click(item(/Paste style/)));
    expect([data("b").icon, data("c").icon]).toEqual(["⭐", "⭐"]);
    expect(past()).toBe(1);
  });
});
