import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";

import { findInText, normalizeQuery } from "@/lib/mindmap/text-match";
import { edgeDim, FIND_DIM, FOCUS_DIM, nodeDim, withSelectionAndDim } from "@/lib/mindmap/dim";
import { findMatches, findMatchSet, useFindStore } from "@/store/find-store";
import { useEditorStore } from "@/store/editor-store";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { FindBar, labelRanges } from "@/components/editor/find/find-bar";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label, ...extra } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function link(source: string, target: string): MindmapEdge {
  return { ...branch(source, target), id: `l_${source}_${target}`, data: { kind: "link" } };
}
function load(nodes: MindmapNode[], edges: MindmapEdge[], readOnly = false) {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "T", nodes, edges, updatedAt: new Date().toISOString() });
  useEditorStore.setState({ readOnly });
}
const st = () => useEditorStore.getState();
const find = () => useFindStore.getState();
const slice = (text: string, q: string) => findInText(text, q).map(([s, e]) => text.slice(s, e));

describe("matching text (Burmese-safe)", () => {
  it("finds ဦ however it was typed, and points at it in the original", () => {
    const composed = "ဦးစီး Leader";
    const decomposed = "\u1025\u102Eးစီး";
    expect(findInText(composed, "\u1025\u102E")).toEqual([[0, 1]]);
    expect(findInText(decomposed, "ဦ")).toEqual([[0, 2]]);
  });

  it("ignores invisible characters on either side", () => {
    expect(slice("မြန်\u200Bမာ စာ", "မြန်မာ")).toEqual(["မြန်\u200Bမာ"]);
    expect(findInText("မြန်မာ", "မြန်\u200Cမာ")).toEqual([[0, 6]]);
    expect(slice("a\u00ADb\u2060c\uFEFFd\u200De", "abcde")).toHaveLength(1);
    // Offsets stay right after an invisible character before the match.
    expect(findInText("\u200Bဆရာ", "ဆရာ")).toEqual([[1, 4]]);
  });

  it("ignores case and finds every place, without overlaps", () => {
    expect(slice("Grammar and GRAMMAR", "gram")).toEqual(["Gram", "GRAM"]);
    expect(findInText("aaaa", "aa")).toEqual([[0, 2], [2, 4]]);
    expect(slice("İstanbul", "i")).toEqual(["İ"]);
  });

  it("takes every character literally", () => {
    expect(slice("a.b (c) [d]", "(c)")).toEqual(["(c)"]);
    expect(findInText("abc", ".*")).toEqual([]);
    expect(findInText("abc", "a|b")).toEqual([]);
  });

  it("never splits a letter from its marks", () => {
    expect(slice("e\u0301cole", "é")).toEqual(["e\u0301"]);
    expect(slice("မြန်", "မ")).toEqual(["မြ"]);
  });

  it("has nothing to look for in an empty or invisible-only query", () => {
    expect(normalizeQuery("\u200B\u00AD")).toBe("");
    expect(findInText("anything", "")).toEqual([]);
    expect(findInText("anything", "\u200B")).toEqual([]);
  });
});

describe("what fades", () => {
  const focused = new Set(["a", "b"]);
  const found = new Set(["b", "c"]);

  it("focus fades outside its branch and blocks clicks; Find fades less and keeps them", () => {
    expect(nodeDim("x", focused, null)).toEqual({ opacity: FOCUS_DIM, pointerEvents: "none" });
    expect(nodeDim("x", null, found)).toEqual({ opacity: FIND_DIM });
    expect(nodeDim("c", focused, found)).toEqual({ opacity: FOCUS_DIM, pointerEvents: "none" }); // focus wins
    expect(nodeDim("x", focused, found)).toEqual({ opacity: FOCUS_DIM, pointerEvents: "none" }); // outside both
    expect(nodeDim("a", focused, found)).toEqual({ opacity: FIND_DIM });
    expect(nodeDim("b", focused, found)).toBeNull();
    expect(nodeDim("x", null, null)).toBeNull();
    expect([FOCUS_DIM, FIND_DIM]).toEqual([0.12, 0.25]);
  });

  it("a line fades with either end", () => {
    expect(edgeDim("b", "c", null, found)).toBeUndefined();
    expect(edgeDim("b", "x", null, found)).toBe(FIND_DIM);
    expect(edgeDim("a", "b", focused, null)).toBeUndefined();
    expect(edgeDim("a", "c", focused, found)).toBe(FOCUS_DIM);
  });

  it("the canvas pass selects and fades, leaving untouched ideas as they are", () => {
    const nodes = [node("a", "A"), node("b", "B"), node("c", "C")];
    const out = withSelectionAndDim(nodes, new Set(["a"]), null, new Set(["a", "b"]));
    expect(out[0]).toMatchObject({ selected: true, style: { opacity: undefined, pointerEvents: undefined } });
    expect(out[1]).toBe(nodes[1]);
    expect(out[2].style).toEqual({ opacity: FIND_DIM, pointerEvents: undefined });
    // Fading clears once Find closes.
    const back = withSelectionAndDim(out, new Set(), null, null);
    expect(back[2].style).toEqual({ opacity: undefined, pointerEvents: undefined });
  });
});

describe("which ideas match, in what order", () => {
  // Stored order isn't outline order: a child comes first here.
  const nodes = [
    node("v", "Vocabulary"),
    node("late", "Vocabulary list"),
    node("root", "စာမေးပွဲ Exams"),
    node("g", "Grammar", { note: "Learn the vocabulary of particles" }),
    node("p", "ပုဒ်ထီး Particles"),
  ];
  const edges = [branch("root", "g"), branch("g", "p"), branch("root", "v"), link("late", "p")];

  it("matches text or note; nothing to fade without a query or a match", () => {
    expect([...findMatchSet(nodes, "VOCAB")!].sort()).toEqual(["g", "late", "v"]);
    expect(findMatchSet(nodes, "")).toBeNull();
    expect(findMatchSet(nodes, "zzz")).toBeNull();
  });

  it("goes in outline order: each main idea, then its branch from the top", () => {
    expect(findMatches(nodes, edges, "vocab")).toEqual(["late", "g", "v"]);
    expect(findMatches(nodes, edges, "a")).toEqual(["late", "root", "g", "p", "v"]);
  });

  it("lists each idea once even in a bad save with a loop", () => {
    const loop = [node("x", "loop a"), node("y", "loop b")];
    expect(findMatches(loop, [branch("x", "y"), branch("y", "x")], "loop")).toEqual(["x", "y"]);
  });
});

describe("going through matches", () => {
  let unmount: () => void;
  beforeEach(() => {
    load(
      [node("r", "Exams"), node("g", "Grammar"), node("p", "Grammar points"), node("v", "Vocab", { note: "grammar too" })],
      [branch("r", "g"), branch("g", "p"), branch("r", "v")],
    );
    unmount = find().mount();
    find().openFind();
    find().setQuery("gram");
  });
  afterEach(() => unmount());

  it("Enter goes to the first, then on, wrapping; back from the start goes to the last", () => {
    find().step(1);
    expect(find().currentId).toBe("g");
    expect(st().selectedNodeIds).toEqual(["g"]);
    find().step(1);
    find().step(1);
    expect(find().currentId).toBe("v");
    find().step(1);
    expect(find().currentId).toBe("g");
    find().setQuery("gram ");
    find().setQuery("gram");
    expect(find().currentId).toBeNull();
    find().step(-1);
    expect(find().currentId).toBe("v");
  });

  it("opens a closed branch to show what it holds", () => {
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "g" ? { ...n, data: { ...n.data, collapsed: true } } : n)) }));
    find().step(1);
    find().step(1);
    expect(find().currentId).toBe("p");
    expect(st().nodes.find((n) => n.id === "g")!.data.collapsed).toBe(false);
    expect(st().revealRequest?.ids).toEqual(["p"]);
  });

  it("does nothing with no matches", () => {
    find().setQuery("zzz");
    find().step(1);
    expect(find().currentId).toBeNull();
    expect(st().selectedNodeIds).toEqual([]);
  });

  it("keeps its place when the matches change under it", () => {
    find().step(1);
    find().step(1); // p
    useEditorStore.setState((s) => ({ nodes: s.nodes.map((n) => (n.id === "g" ? { ...n, data: { ...n.data, label: "Syntax" } } : n)) }));
    find().step(1);
    expect(find().currentId).toBe("v");
  });

  it("can only open where there's a bar, and clears when the last bar goes", () => {
    unmount();
    expect(find().open).toBe(false);
    expect(find().query).toBe("");
    expect(find().openFind()).toBe(false);
    unmount = find().mount();
    expect(find().openFind()).toBe(true);
  });
});

describe("the find bar", () => {
  const keydown = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    act(() => void target.dispatchEvent(e));
    return e;
  };
  const box = () => screen.getByRole("textbox", { name: "Find on the canvas" });
  const status = () => box().parentElement!.querySelector("[aria-live]")!.textContent;

  beforeEach(() => {
    load(
      [node("r", "စာမေးပွဲ Exams"), node("g", "သဒ္ဒါ Grammar"), node("v", "Vocabulary", { note: "သဒ္ဒါ words" })],
      [branch("r", "g"), branch("r", "v")],
    );
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function setup(readOnly = false) {
    if (readOnly) useEditorStore.setState({ readOnly: true });
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    render(<FindBar />);
  }

  it("⌘F / Ctrl+F opens it with the cursor in the box — also on a Myanmar keyboard", () => {
    setup();
    expect(screen.queryByRole("search")).toBeNull();
    const e = keydown({ key: "ဖ", code: "KeyF", ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(box());
  });

  it("leaves ⌘F to the browser where there's no canvas", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    const e = keydown({ key: "f", metaKey: true });
    expect(e.defaultPrevented).toBe(false);
    expect(find().open).toBe(false);
  });

  it("counts as you type, then Enter and Shift+Enter go through them", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "သဒ္ဒါ" } });
    expect(status()).toBe("2 found");
    expect(st().selectedNodeIds).toEqual([]); // typing doesn't move anything
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(status()).toBe("1 of 2");
    expect(st().selectedNodeIds).toEqual(["g"]);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(status()).toBe("2 of 2 · in its note");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(status()).toBe("1 of 2");
    // Back from the first goes to the last (three matches, so back ≠ forward).
    fireEvent.change(box(), { target: { value: "a" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(status()).toBe("1 of 3");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(status()).toBe("3 of 3");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(status()).toBe("2 of 3");
    fireEvent.change(box(), { target: { value: "xyz" } });
    expect(status()).toBe("No matches");
    expect(screen.getByRole("button", { name: "Next match" })).toBeDisabled();
  });

  it("leaves Enter to the input method while it's composing", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "သဒ္ဒါ" } });
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(status()).toBe("2 found");
  });

  it("Esc closes it and leaves the idea found selected", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "grammar" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("search")).toBeNull();
    expect(st().selectedNodeIds).toEqual(["g"]);
  });

  it("on the canvas: ⌘G steps, Esc closes Find before deselecting", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "a" } });
    act(() => box().blur());
    keydown({ key: "g", metaKey: true });
    expect(find().currentId).toBe("r");
    keydown({ key: "G", code: "KeyG", metaKey: true, shiftKey: true });
    expect(find().currentId).toBe("v");
    keydown({ key: "Escape" });
    expect(find().open).toBe(false);
    expect(st().selectedNodeIds).toEqual(["v"]);
    keydown({ key: "Escape" });
    expect(st().selectedNodeIds).toEqual([]);
  });

  it("reopening keeps the last search, selected to type over", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "Exams" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    keydown({ key: "f", metaKey: true });
    const input = box() as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["Exams", 0, 5]);
  });

  it("⌘F in the box selects what's there; the arrows keep the cursor in the box", () => {
    setup();
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "Exams" } });
    (box() as HTMLInputElement).setSelectionRange(5, 5);
    fireEvent.keyDown(box(), { key: "f", metaKey: true });
    expect([(box() as HTMLInputElement).selectionStart, (box() as HTMLInputElement).selectionEnd]).toEqual([0, 5]);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Next match" }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(status()).toBe("1 of 1");
  });

  it("works on a view-only map", () => {
    setup(true);
    keydown({ key: "f", metaKey: true });
    fireEvent.change(box(), { target: { value: "vocab" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(st().selectedNodeIds).toEqual(["v"]);
  });

  it("isn't opened from inside a dialog", () => {
    setup();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const field = document.createElement("button");
    dialog.appendChild(field);
    document.body.appendChild(dialog);
    keydown({ key: "f", metaKey: true }, field);
    expect(find().open).toBe(false);
    dialog.remove();
  });
});

describe("marking the words in an idea", () => {
  it("covers each match in the idea's own text, Burmese included", () => {
    const el = document.createElement("div");
    el.innerHTML = `<span class="dot"></span><span>Exam</span>`;
    const label = "မြန်\u200Bမာ Myanmar and မြန်မာ";
    const span = document.createElement("span");
    span.textContent = label;
    el.appendChild(span);
    const ranges = labelRanges(el, label, "မြန်မာ");
    expect(ranges.map((r) => r.toString())).toEqual(["မြန်\u200Bမာ", "မြန်မာ"]);
    expect(ranges[0].startContainer).toBe(span.firstChild);
  });

  it("marks nothing when the label isn't shown as text (a picture) or doesn't match", () => {
    const el = document.createElement("div");
    el.innerHTML = "<img alt='photo.png'>";
    expect(labelRanges(el, "photo.png", "photo")).toEqual([]);
    el.textContent = "Grammar";
    expect(labelRanges(el, "Grammar", "vocab")).toEqual([]);
  });
});

describe("sharing the top of the canvas", () => {
  afterEach(() => cleanup());

  it("focus and connect banners drop a row while Find is open (only on a narrow canvas)", async () => {
    const { FocusModeBanner } = await import("@/components/editor/focus-mode-banner");
    const { ConnectModeBanner } = await import("@/components/editor/connect-mode-banner");
    load([node("a", "A"), node("b", "B")], [branch("a", "b")]);
    useEditorStore.setState({ focusedNodeId: "a", connectFromId: "b" });
    const unmount = find().mount();
    const { container } = render(<><FocusModeBanner /><ConnectModeBanner /></>);
    const [focusBanner, connectBanner] = [...container.children] as HTMLElement[];
    expect(focusBanner.className).toMatch(/(^| )top-4( |$)/);
    expect(focusBanner.className).not.toContain("max-xl:");
    expect(connectBanner.className).toMatch(/(^| )top-16( |$)/);
    act(() => void find().openFind());
    expect(focusBanner.className).toContain("max-xl:top-16");
    expect(connectBanner.className).toContain("max-xl:top-28");
    act(() => useEditorStore.setState({ focusedNodeId: null }));
    expect(connectBanner.className).toContain("max-xl:top-16");
    act(() => unmount());
  });

  it("the bar marks where it covers the canvas, and brings its own highlight colours", () => {
    load([node("a", "A")], []);
    const unmount = find().mount();
    act(() => void find().openFind());
    const { container } = render(<FindBar />);
    const bar = screen.getByRole("search");
    expect(bar.getAttribute("data-covers-canvas")).toBe("top");
    expect(container.querySelector("style")?.textContent).toMatch(/::highlight\(find-match\).*::highlight\(find-current\)/);
    act(() => unmount());
  });

  it("keeps ::highlight out of globals.css — the CSS build rejects the whole file", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/globals.css", "utf8")).not.toContain("::highlight(");
  });
});
