import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import NoteMarkdownView from "@/components/editor/note/note-markdown-view";
import { NoteMarkdown } from "@/components/editor/note/note-markdown";
import { applyNoteEdit } from "@/components/editor/note/note-toolbar";
import { NodeInspectorPanel } from "@/components/editor/inspector/node-inspector-panel";
import { PresentationOverlay } from "@/components/editor/presentation/presentation-overlay";
import { insertBlock, mathBlock, MATH_SNIPPETS, TABLE_SNIPPET, toggleList, toggleWrap } from "@/lib/mindmap/note-format";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode } from "@/types/mindmap";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

afterEach(() => cleanup());

const view = (text: string) => render(<NoteMarkdownView text={text} />).container;

describe("how a note shows", () => {
  it("draws $$ maths — as a block on its own lines, inline inside a sentence", () => {
    const block = view("Elasticity:\n\n$$\nE_d = \\frac{\\%\\Delta Q}{\\%\\Delta P}\n$$");
    expect(block.querySelector(".katex-display .katex")).not.toBeNull();
    expect(block.querySelector(".katex-mathml annotation")?.textContent).toContain("\\frac{\\%\\Delta Q}{\\%\\Delta P}");
    const inline = view("ဈေးနှုန်း $$P$$ တက်ရင်");
    expect(inline.querySelector(".katex")).not.toBeNull();
    expect(inline.querySelector(".katex-display")).toBeNull();
    expect(inline.textContent).toContain("ဈေးနှုန်း");
  });

  it("leaves single dollar signs alone: \"$100 and $200\" is money, not maths", () => {
    const c = view("It costs $100 and $200 later.");
    expect(c.querySelector(".katex")).toBeNull();
    expect(c.textContent).toBe("It costs $100 and $200 later.");
  });

  it("shows a formula it can't read as its source instead of breaking", () => {
    const c = view("$$\n\\frac{1}{\n$$\n\nstill here");
    expect(c.querySelector(".katex-error")).not.toBeNull();
    expect(c.textContent).toContain("still here");
  });

  it("never runs HTML typed or pasted into a note", () => {
    const c = view('<script>window.__x = 1</script>\n\n<img src="x" onerror="window.__x = 2">\n\n<b>bold?</b> text');
    expect(c.querySelector("script, img, b")).toBeNull();
    expect(c.textContent).toContain("text");
    expect((window as unknown as { __x?: number }).__x).toBeUndefined();
  });

  it("GitHub-style tables, task lists, strikethrough and bare web addresses", () => {
    const c = view(`${TABLE_SNIPPET}\n\n- [x] done\n- [ ] todo\n\n~~old~~ and www.example.com`);
    expect([...c.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Heading", "Heading"]);
    expect(c.querySelectorAll("td")).toHaveLength(2);
    expect([...c.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map((i) => i.checked)).toEqual([true, false]);
    expect(c.querySelector("del")?.textContent).toBe("old");
    expect(c.querySelector("a")?.getAttribute("href")).toBe("http://www.example.com");
  });

  it("links open in a new tab without access back to the map; script links are dropped", () => {
    const c = view("[notes](https://example.com/a) and [bad](javascript:alert(1))");
    const [good, bad] = [...c.querySelectorAll("a")];
    expect(good.getAttribute("target")).toBe("_blank");
    expect(good.getAttribute("rel")).toBe("noopener noreferrer");
    expect(bad.getAttribute("href") ?? "").not.toMatch(/javascript/i);
  });

  it("shows the plain text while the formatter loads, then the formatted note", async () => {
    const { container } = render(<NoteMarkdown text={"**ပထမ** first $$x^2$$"} />);
    expect(container.querySelector("p.whitespace-pre-wrap")?.textContent).toBe("**ပထမ** first $$x^2$$");
    await waitFor(() => expect(container.querySelector("strong")?.textContent).toBe("ပထမ"));
    expect(container.querySelector(".katex")).not.toBeNull();
  });
});

describe("the note toolbar's edits", () => {
  it("bold/italic wrap the selection, or a placeholder ready to type over, and toggle off", () => {
    expect(toggleWrap("a word here", 2, 6, "**", "bold")).toEqual({ text: "a **word** here", start: 4, end: 8 });
    expect(toggleWrap("a **word** here", 4, 8, "**", "bold")).toEqual({ text: "a word here", start: 2, end: 6 });
    expect(toggleWrap("a **word** here", 2, 10, "**", "bold")).toEqual({ text: "a word here", start: 2, end: 6 });
    expect(toggleWrap("ab", 1, 1, "*", "italic")).toEqual({ text: "a*italic*b", start: 2, end: 8 });
    expect(toggleWrap("ဈေးနှုန်း", 0, 9, "**", "bold").text).toBe("**ဈေးနှုန်း**");
    // Bold and italic together: stars are counted, not just matched.
    expect(toggleWrap("**word**", 2, 6, "*", "italic").text).toBe("***word***");
    expect(toggleWrap("***word***", 3, 7, "*", "italic").text).toBe("**word**");
    expect(toggleWrap("***word***", 3, 7, "**", "bold").text).toBe("*word*");
    expect(toggleWrap("*word*", 1, 5, "**", "bold").text).toBe("***word***");
    expect(toggleWrap("**word**", 0, 8, "*", "italic").text).toBe("***word***");
  });

  it("list adds or removes \"- \" on every selected line, skipping blank lines", () => {
    expect(toggleList("one\ntwo", 1, 1)).toEqual({ text: "- one\ntwo", start: 3, end: 3 });
    const text = "one\n\ntwo\nthree";
    const on = toggleList(text, 0, text.length);
    expect(on.text).toBe("- one\n\n- two\n- three");
    expect(toggleList(on.text, on.start, on.end).text).toBe(text);
  });

  it("a table or formula goes on lines of its own, with its first part selected", () => {
    const t = insertBlock("before after", 7, 7, TABLE_SNIPPET, "Heading");
    expect(t.text).toBe(`before \n\n${TABLE_SNIPPET}\n\nafter`);
    expect(t.text.slice(t.start, t.end)).toBe("Heading");
    const f = insertBlock("", 0, 0, mathBlock("\\sqrt{x}"), "x");
    expect(f.text).toBe("$$\n\\sqrt{x}\n$$");
    expect(f.text.slice(f.start, f.end)).toBe("x");
    const end = insertBlock("line\n", 5, 5, mathBlock("MR = MC"));
    expect(end).toEqual({ text: "line\n\n$$\nMR = MC\n$$", start: 19, end: 19 });
  });

  it("a formula's placeholder is what gets selected — not the same letter inside \\frac", () => {
    for (const s of MATH_SNIPPETS.filter((s) => s.select)) {
      const e = insertBlock("", 0, 0, mathBlock(s.tex), s.select);
      expect([e.text[e.start - 1], e.text.slice(e.start, e.end), e.text[e.end]], s.label).toEqual(["{", s.select, "}"]);
    }
    const frac = MATH_SNIPPETS.find((s) => s.label === "Fraction")!;
    const e = insertBlock("", 0, 0, mathBlock(frac.tex), frac.select);
    expect(e.text.slice(0, e.start)).toBe("$$\n\\frac{");
  });

  it("every formula snippet draws without an error", () => {
    for (const s of MATH_SNIPPETS) {
      const c = view(mathBlock(s.tex));
      expect(c.querySelector(".katex-error"), s.label).toBeNull();
      expect(c.querySelector(".katex-display"), s.label).not.toBeNull();
    }
  });

  it("applying an edit keeps the cursor where the edit asks (also where the browser can't insert)", () => {
    const ta = document.createElement("textarea");
    document.body.appendChild(ta);
    ta.value = "a word";
    const setText = vi.fn();
    applyNoteEdit(ta, toggleWrap("a word", 2, 6, "**", "bold"), setText);
    expect(setText).toHaveBeenCalledWith("a **word**");
    expect([ta.value, ta.selectionStart, ta.selectionEnd]).toEqual(["a **word**", 4, 8]);
    ta.remove();
  });
});

describe("notes in the details panel", () => {
  function load(note: string | undefined, readOnly = false) {
    const nodes: MindmapNode[] = [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "စီးပွားရေး Economics", note } }];
    useEditorStore.getState().loadMindmap({ id: "m1", title: "T", nodes, edges: [], updatedAt: new Date().toISOString() });
    useEditorStore.setState({ readOnly, inspectorNodeId: "a" });
  }
  const box = () => screen.getByPlaceholderText(/Add a note/) as HTMLTextAreaElement;
  const note = () => useEditorStore.getState().nodes[0].data.note;
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}"))));
  afterEach(() => vi.unstubAllGlobals());

  it("Bold wraps what's selected, keeps it selected, and is saved when you leave the box", () => {
    load("demand curve");
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    box().focus();
    box().setSelectionRange(0, 6);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: /^Bold/ }))).toBe(false); // focus stays
    fireEvent.click(screen.getByRole("button", { name: /^Bold/ }));
    expect([box().value, box().selectionStart, box().selectionEnd]).toEqual(["**demand** curve", 2, 8]);
    fireEvent.blur(box());
    expect(note()).toBe("**demand** curve");
  });

  it("⌘B / Ctrl+I work in the box, on any keyboard layout, not while composing", () => {
    load("supply");
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    box().setSelectionRange(0, 6);
    fireEvent.keyDown(box(), { key: "b", metaKey: true });
    expect(box().value).toBe("**supply**");
    box().setSelectionRange(2, 8);
    fireEvent.keyDown(box(), { key: "ိ", code: "KeyI", ctrlKey: true, isComposing: true });
    expect(box().value).toBe("**supply**");
    fireEvent.keyDown(box(), { key: "ိ", code: "KeyI", ctrlKey: true });
    expect(box().value).toBe("***supply***");
  });

  it("a formula from the Σ menu goes in at the cursor once the menu closes", async () => {
    load("Price elasticity: see below");
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    box().focus();
    box().setSelectionRange(17, 17);
    const trigger = screen.getByRole("button", { name: "Formula" });
    // Pressing the trigger remembers the cursor (jsdom has no real pointer events, so
    // the menu itself is opened from the keyboard).
    fireEvent.pointerDown(trigger);
    box().setSelectionRange(0, 0); // the menu taking focus mustn't lose that spot
    fireEvent.keyDown(trigger, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("menu")).toBeInTheDocument());
    act(() => void fireEvent.click(screen.getByRole("menuitem", { name: "Elasticity" })));
    await waitFor(() =>
      expect(box().value).toBe("Price elasticity:\n\n$$\nE_d = \\frac{\\%\\Delta Q}{\\%\\Delta P}\n$$\n\n see below"),
    );
    expect(document.activeElement).toBe(box());
  });

  it("Preview draws the maths", async () => {
    load("$$\nMR = MC\n$$");
    const { container } = render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByRole("toolbar", { name: "Note formatting" })).toBeNull();
    await waitFor(() => expect(container.querySelector(".katex-display")).not.toBeNull());
  });

  it("view-only: the note shows formatted — no box, no toolbar", async () => {
    load("**ဝယ်လိုအား** Demand", true);
    const { container } = render(<NodeInspectorPanel endpoint="/api/shared/t" />);
    expect(screen.queryByPlaceholderText(/Add a note/)).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "Note formatting" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
    await waitFor(() => expect(container.querySelector("strong")?.textContent).toBe("ဝယ်လိုအား"));
  });
});

describe("notes when presenting", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ attachments: [] })))));
  afterEach(() => vi.unstubAllGlobals());

  it("draws the maths and tables of a slide's note", async () => {
    const nodes: MindmapNode[] = [
      { id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "GDP", note: `$$\nY = C + I + G + (X - M)\n$$\n\n${TABLE_SNIPPET}` } },
    ];
    useEditorStore.getState().loadMindmap({ id: "m1", title: "T", nodes, edges: [], updatedAt: new Date().toISOString() });
    const { container } = render(<PresentationOverlay endpoint="/api/mindmaps/m1" onClose={() => {}} />);
    await waitFor(() => expect(container.querySelector(".katex-display")).not.toBeNull());
    expect(container.querySelector("table")).not.toBeNull();
  });
});
