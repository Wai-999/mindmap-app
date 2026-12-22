"use client";

import { toast } from "sonner";
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref } from "react";

import { hasMyanmar } from "@/lib/i18n/script";
import { zawgyiTextToUnicode } from "@/lib/zawgyi";
import { keyOf } from "@/components/editor/keyboard/shortcut-scope";
import { cn } from "@/lib/utils";

// Block-level elements a browser may leave in a contentEditable (Chrome wraps lines in
// <div>s; content pasted before the plain-text paste handler existed, or dropped in by
// drag-and-drop, can carry <p>, <li>…). Each starts a new line in the label.
const BLOCK_ELEMENTS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE",
  "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P",
  "PRE", "SECTION", "TABLE", "TR", "UL",
]);
const SKIPPED_ELEMENTS = new Set(["STYLE", "SCRIPT", "TEMPLATE"]);

/**
 * The label text inside a contentEditable, line breaks included. Walks the whole tree:
 * the old version only read the element's *direct* text nodes, so anything wrapped in
 * <span>/<b>/<div> (exactly what pasting from a web page, Word or a PDF produces) was
 * silently dropped when the edit was committed. Plain `.textContent` isn't an option
 * either — a <br> contributes nothing to it, collapsing multi-line labels.
 */
export function getEditableText(root: Node): string {
  let out = "";
  let needBreak = false;
  // A <br> that is the label's very last content draws no line of its own — the
  // browser keeps it only as a placeholder (see insertLineBreakAtCaret) — so it
  // adds no line break. "a<br>" is "a"; "a<br><br>" is "a" plus an empty line;
  // a lone "<br>" (an emptied editor) is "".
  const trailingPlaceholder = lastContentChild(root);
  const push = (text: string) => {
    if (!text) return;
    if (needBreak && out && !out.endsWith("\n")) out += "\n";
    needBreak = false;
    out += text;
  };
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        push(child.textContent ?? "");
      } else if (child.nodeName === "BR") {
        if (child === trailingPlaceholder) continue;
        out += "\n";
        needBreak = false;
      } else if (child.nodeType === Node.ELEMENT_NODE && !SKIPPED_ELEMENTS.has(child.nodeName)) {
        const block = BLOCK_ELEMENTS.has(child.nodeName);
        if (block && out && !out.endsWith("\n")) needBreak = true;
        walk(child);
        if (block) needBreak = true;
      }
    }
  };
  walk(root);
  return out;
}

function lastContentChild(root: Node): ChildNode | null {
  let n = root.lastChild;
  while (n && n.nodeType === Node.TEXT_NODE && !n.textContent) n = n.previousSibling;
  return n?.nodeName === "BR" ? n : null;
}

// Is there anything (text or an element) after `node` inside `root`?
function hasContentAfter(node: Node, root: Node): boolean {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode) {
    for (let s = n.nextSibling; s; s = s.nextSibling) {
      if (s.nodeType !== Node.TEXT_NODE || s.textContent) return true;
    }
  }
  return false;
}

// Shift+Enter's "new line" — a real <br> element at the caret (replacing any current
// selection), not a bare "\n" text node. A trailing "\n" text node with nothing after
// it is ambiguous for browsers to resolve a caret position around (whitespace at the
// very end of an editable region isn't reliably addressable), so a keystroke typed
// right after the break lands BEFORE it instead of after — <br> is a real rendered
// element and doesn't have that boundary quirk, which is why execCommand's own
// "insertLineBreak" uses one internally. getEditableText turns each <br> back into
// "\n" when the edit commits.
export function insertLineBreakAtCaret() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const br = document.createElement("br");
  range.insertNode(br);
  // A <br> with nothing after it is only a placeholder to the browser: it draws no
  // new line, and text typed "after" it is put BEFORE it (so Shift+Enter at the end
  // of a label used to lose the break). When the break is the last thing in the
  // label, a second <br> holds the new, still-empty last line and the caret goes
  // between the two. getEditableText ignores that trailing placeholder.
  const root = br.parentElement?.closest("[contenteditable]") ?? br.parentNode;
  if (root && !hasContentAfter(br, root)) br.after(document.createElement("br"));
  range.setStartAfter(br);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * Inserts text at the caret as text nodes + <br>s — no markup from the clipboard. Returns
 * the text nodes it made, one per non-empty line (3z converts exactly those).
 */
export function insertPlainTextAtCaret(text: string): Text[] {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return [];
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const fragment = document.createDocumentFragment();
  const lines: Text[] = [];
  let last: Node | null = null;
  text.split("\n").forEach((line, index) => {
    if (index > 0) {
      last = document.createElement("br");
      fragment.appendChild(last);
    }
    if (line) {
      last = document.createTextNode(line);
      lines.push(last as Text);
      fragment.appendChild(last);
    }
  });
  if (!last) return [];
  range.insertNode(fragment);
  range.setStartAfter(last);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return lines;
}

/**
 * Swaps pasted lines for others in place — only if every one is still there exactly as
 * pasted (typed into, or removed: left alone). The caret sits after them, so it stays.
 */
export function swapPastedLines(lines: Text[], from: string, to: string): boolean {
  const before = from.split("\n").filter(Boolean);
  const after = to.split("\n").filter(Boolean);
  if (before.length !== lines.length || after.length !== lines.length) return false;
  if (!lines.every((node, i) => node.isConnected && node.data === before[i])) return false;
  lines.forEach((node, i) => {
    node.data = after[i];
  });
  return true;
}

export interface EditableLabelProps {
  ref?: Ref<HTMLDivElement>;
  /** The committed label; the editor is uncontrolled while typing. */
  initialText: string;
  className?: string;
  /** Polygon shapes get a little vertical padding for Burmese stacked marks. */
  polygon?: boolean;
  placeholder?: string;
  onCommit: (text: string) => void;
  /** Called with the live text as it's typed (e.g. a sticky re-fits its font). */
  onTextChange?: (text: string) => void;
  /** ⌘B / Ctrl+B: bold for the whole label (2b-7). */
  onToggleBold?: () => void;
  /**
   * After editing has ended: replace text in the saved label; false if it isn't there
   * (3z: pasted Zawgyi converted, or its Undo, once the label is no longer open).
   */
  onReplaceSaved?: (from: string, to: string) => boolean;
}

/**
 * The one inline label editor shared by every node kind (card, sticky, text box).
 * Enter commits, Shift+Enter adds a line, Esc also commits (deliberate: Esc is how
 * people "finish" typing, and throwing the text away would lose work).
 */
export function EditableLabel({
  ref,
  initialText,
  className,
  polygon = false,
  placeholder = "Type to enter text",
  onCommit,
  onTextChange,
  onToggleBold,
  onReplaceSaved,
}: EditableLabelProps) {
  // Safari fires compositionend *before* the keydown of the Enter that confirms an IME
  // candidate (WebKit bug 165004), so that keydown reports isComposing=false. Holding
  // the flag until the next tick covers it, alongside the isComposing / 229 checks.
  const composingRef = useRef(false);
  const [isEmpty, setIsEmpty] = useState(initialText === "");
  const [isMyanmar, setIsMyanmar] = useState(hasMyanmar(initialText));

  function syncFrom(el: HTMLElement) {
    const text = getEditableText(el);
    onTextChange?.(text);
    const empty = text.trim() === "";
    if (empty !== isEmpty) setIsEmpty(empty);
    const myanmar = hasMyanmar(text);
    if (myanmar !== isMyanmar) setIsMyanmar(myanmar);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Never let a key inside the editor reach the canvas shortcuts (Delete, Tab…).
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.keyCode === 229 || composingRef.current) return;
    // The browser's own ⌘B/⌘I/⌘U would format just the selection with <b>/<i>/<u> —
    // markup a label can't keep (it's plain text), so it vanished on commit. ⌘B makes
    // the whole idea bold instead; italic and underline stay off (they sit badly on
    // Burmese marks). Any keyboard layout (e.code).
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      const key = keyOf(e.nativeEvent);
      if (key === "b" || key === "i" || key === "u") {
        e.preventDefault();
        if (key === "b") onToggleBold?.();
        return;
      }
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) {
        insertLineBreakAtCaret();
        syncFrom(e.currentTarget);
      } else {
        e.currentTarget.blur();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const lines = text ? insertPlainTextAtCaret(text) : [];
    syncFrom(el);
    if (lines.length > 0 && hasMyanmar(text)) void convertPasted(el, lines, text);
  }

  // 3z: pasted Burmese in Zawgyi becomes Unicode a moment after it lands (the detector
  // loads on first use), with "Converted from Zawgyi · Undo". While the label is open the
  // pasted lines are swapped in place; once it's closed, in the saved label.
  async function convertPasted(el: HTMLElement, lines: Text[], text: string) {
    const unicode = await zawgyiTextToUnicode(text);
    if (unicode === null) return;
    const swap = (from: string, to: string) => {
      if (!el.isConnected) return onReplaceSaved?.(from, to) ?? false;
      if (!swapPastedLines(lines, from, to)) return false;
      syncFrom(el);
      return true;
    };
    if (!swap(text, unicode)) return;
    toast("Converted from Zawgyi", { action: { label: "Undo", onClick: () => void swap(unicode, text) } });
  }

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Label"
      lang={isMyanmar ? "my" : undefined}
      // Spellcheckers mark every Burmese word as a misspelling.
      spellCheck={!isMyanmar}
      data-placeholder={placeholder}
      data-empty={isEmpty ? "true" : undefined}
      className={cn(
        "relative",
        // Absolutely positioned so the caret still sits at the start of the empty box.
        "data-[empty=true]:before:pointer-events-none data-[empty=true]:before:absolute data-[empty=true]:before:inset-0",
        "data-[empty=true]:before:opacity-50 data-[empty=true]:before:content-[attr(data-placeholder)]",
        className,
        isMyanmar && "leading-[1.6]",
        isMyanmar && polygon && "py-[0.15em]",
      )}
      onInput={(e) => syncFrom(e.currentTarget)}
      onPaste={handlePaste}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={() => {
        setTimeout(() => {
          composingRef.current = false;
        }, 0);
      }}
      onKeyDown={handleKeyDown}
      onBlur={(e) => onCommit(getEditableText(e.currentTarget))}
    >
      {initialText}
    </div>
  );
}
