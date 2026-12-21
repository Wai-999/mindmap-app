"use client";

import { useEffect, useMemo, useRef } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import { useEditorStore } from "@/store/editor-store";
import { findMatches, useFindStore } from "@/store/find-store";
import { containsQuery, findInText, normalizeQuery } from "@/lib/mindmap/text-match";
import { isComposingKey, keyOf } from "@/components/editor/keyboard/shortcut-scope";
import type { MindmapNode } from "@/types/mindmap";

// Find on the canvas (2b-5): a small pill at the top left, opened with ⌘F/Ctrl+F.
// Typing shows how many ideas match and fades the rest; Enter goes to the next one
// (Shift+Enter the previous), opening its branch if it's closed. Esc closes it and
// leaves the last idea found selected. Mounted wherever there's a canvas; while
// none is, ⌘F is left to the browser.
export function FindBar() {
  const mount = useFindStore((f) => f.mount);
  const open = useFindStore((f) => f.open);
  useEffect(() => mount(), [mount]);
  return open ? <FindPill /> : null;
}

function FindPill() {
  const query = useFindStore((f) => f.query);
  const currentId = useFindStore((f) => f.currentId);
  const focusSeq = useFindStore((f) => f.focusSeq);
  const { setQuery, step, closeFind } = useFindStore.getState();
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const ids = useMemo(() => findMatches(nodes, edges, query), [nodes, edges, query]);
  const inputRef = useRef<HTMLInputElement>(null);

  // ⌘F again puts the cursor back in the box, with what's there selected.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSeq]);

  useFindHighlights(nodes, ids, query, currentId);

  const q = normalizeQuery(query);
  const at = currentId ? ids.indexOf(currentId) : -1;
  const current = at >= 0 ? nodes.find((n) => n.id === currentId) : undefined;
  const status = !q
    ? ""
    : ids.length === 0
      ? "No matches"
      : at >= 0
        ? `${at + 1} of ${ids.length}${current && !containsQuery(current.data.label, q) ? " · in its note" : ""}`
        : `${ids.length} found`;

  return (
    <div
      role="search"
      data-editor-chrome
      // Going to a match keeps it out from under this bar (see revealCenter).
      data-covers-canvas="top"
      className="bg-card absolute top-4 left-4 z-20 flex max-w-[calc(100%-2rem)] items-center gap-1 rounded-full border py-1 pr-1 pl-3 shadow-elev-3"
    >
      <style>{HIGHLIGHT_CSS}</style>
      <Search className="text-muted-foreground size-3.5 shrink-0" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // Enter also confirms a Burmese/CJK input method's text — leave it to the IME.
          if (isComposingKey(e.nativeEvent)) return;
          const mod = e.metaKey || e.ctrlKey;
          const key = keyOf(e.nativeEvent);
          if (e.key === "Enter" || (mod && key === "g")) {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            closeFind();
          } else if (mod && key === "f") {
            e.preventDefault();
            e.currentTarget.select();
          }
        }}
        placeholder="Find"
        aria-label="Find on the canvas"
        spellCheck={false}
        className="placeholder:text-muted-foreground w-40 bg-transparent py-0.5 text-sm outline-none sm:w-48"
      />
      <span aria-live="polite" className="text-muted-foreground shrink-0 px-1 text-xs whitespace-nowrap tabular-nums">
        {status}
      </span>
      {/* Buttons keep the cursor in the box, so typing can carry on. */}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step(-1)}
        disabled={ids.length === 0}
        className="hover:bg-accent rounded-full p-1 disabled:opacity-40"
        aria-label="Previous match"
      >
        <ChevronUp className="size-3.5" />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => step(1)}
        disabled={ids.length === 0}
        className="hover:bg-accent rounded-full p-1 disabled:opacity-40"
        aria-label="Next match"
      >
        <ChevronDown className="size-3.5" />
      </button>
      <button type="button" onClick={closeFind} className="hover:bg-accent rounded-full p-1" aria-label="Close find">
        <X className="size-3.5" />
      </button>
    </div>
  );
}

const ALL = "find-match";
const CURRENT = "find-current";
// Words matching, and the one last gone to. Here rather than in globals.css: the CSS
// build's parser doesn't know ::highlight() yet and rejects the whole file.
const HIGHLIGHT_CSS = `::highlight(${ALL}){background-color:color-mix(in oklab,#facc15 50%,transparent)}::highlight(${CURRENT}){background-color:#f59e0b;color:#111}`;

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

/**
 * Marks the matching words inside each idea's own text, without touching how ideas
 * render: the browser paints named highlights over ranges of the existing text
 * (styled in globals.css). Browsers without highlight support just skip it — the
 * fading still shows which ideas match.
 */
function useFindHighlights(nodes: MindmapNode[], ids: string[], query: string, currentId: string | null) {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined)?.highlights;
  const Highlight = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;

  useEffect(() => {
    if (!registry || !Highlight) return;
    const paint = () => {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const all: Range[] = [];
      const current: Range[] = [];
      for (const id of ids) {
        const node = byId.get(id);
        const el = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
        if (!node || !el) continue;
        (id === currentId ? current : all).push(...labelRanges(el, node.data.label, query));
      }
      registry.set(ALL, new Highlight(...all));
      registry.set(CURRENT, new Highlight(...current));
    };
    // Now, and again once the canvas has drawn this change (a branch just opened
    // adds its ideas a frame later).
    paint();
    const frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [registry, Highlight, nodes, ids, query, currentId]);

  useEffect(
    () => () => {
      registry?.delete(ALL);
      registry?.delete(CURRENT);
    },
    [registry],
  );
}

/** Ranges over the matches in the text an idea shows (its label, as one text node). */
export function labelRanges(root: Element, label: string, query: string): Range[] {
  const spans = label ? findInText(label, query) : [];
  if (spans.length === 0) return [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if ((t as Text).data !== label) continue;
    return spans.map(([start, end]) => {
      const range = root.ownerDocument.createRange();
      range.setStart(t, start);
      range.setEnd(t, end);
      return range;
    });
  }
  return [];
}
