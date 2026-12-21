"use client";

import { useRef, type RefObject } from "react";
import { Bold, Italic, List, Sigma, Table } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  insertBlock,
  MATH_SNIPPETS,
  mathBlock,
  TABLE_SNIPPET,
  toggleList,
  toggleWrap,
  type TextEdit,
} from "@/lib/mindmap/note-format";
import { cn } from "@/lib/utils";
import { modKeyLabel } from "@/components/editor/keyboard/use-clipboard";

/**
 * Applies a toolbar edit to the note box. Only the part that changed is replaced, via
 * the browser's own "insert text" — so ⌘Z/Ctrl+Z undoes it like typing. Where that
 * isn't available, the new text is set directly (`setText`). Then the selection the
 * edit asks for is restored.
 */
export function applyNoteEdit(ta: HTMLTextAreaElement, edit: TextEdit, setText: (text: string) => void) {
  const old = ta.value;
  const next = edit.text;
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  ta.focus();
  ta.setSelectionRange(head, old.length - tail);
  let done = false;
  try {
    done = document.execCommand?.("insertText", false, next.slice(head, next.length - tail)) ?? false;
  } catch {
    done = false;
  }
  if (!done || ta.value !== next) {
    // Written to the box first, so React's update finds it already there and leaves
    // the selection alone.
    ta.value = next;
    setText(next);
  }
  ta.setSelectionRange(edit.start, edit.end);
}

/** Bold, italic, list, table and formulas for the note box (shown while editing). */
export function NoteToolbar({
  textareaRef,
  onEdit,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onEdit: (edit: TextEdit) => void;
}) {
  // Where the cursor was when the formula menu opened (the menu takes focus).
  const saved = useRef<{ start: number; end: number } | null>(null);
  const pending = useRef<(typeof MATH_SNIPPETS)[number] | null>(null);

  const run = (make: (text: string, start: number, end: number) => TextEdit) => {
    const ta = textareaRef.current;
    if (!ta) return;
    onEdit(make(ta.value, ta.selectionStart, ta.selectionEnd));
  };

  const button = (label: string, icon: React.ReactNode, make: (t: string, s: number, e: number) => TextEdit) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      // Keeps the cursor (and what's selected) in the note box.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => run(make)}
      className={BTN}
    >
      {icon}
    </button>
  );

  return (
    <div role="toolbar" aria-label="Note formatting" className="flex items-center gap-0.5">
      {button(`Bold (${modKeyLabel()}B)`, <Bold className="size-3.5" />, (t, s, e) => toggleWrap(t, s, e, "**", "bold"))}
      {button(`Italic (${modKeyLabel()}I)`, <Italic className="size-3.5" />, (t, s, e) => toggleWrap(t, s, e, "*", "italic"))}
      {button("Bulleted list", <List className="size-3.5" />, toggleList)}
      {button("Table", <Table className="size-3.5" />, (t, s, e) => insertBlock(t, s, e, TABLE_SNIPPET, "Heading"))}
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Formula"
          title="Formula"
          className={BTN}
          onPointerDown={() => {
            const ta = textareaRef.current;
            saved.current = ta ? { start: ta.selectionStart, end: ta.selectionEnd } : null;
          }}
        >
          <Sigma className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-56"
          // The formula goes in once the menu has let go of focus (while open it keeps
          // focus to itself), and the cursor goes back to the note, not this button.
          onCloseAutoFocus={(e) => {
            const snippet = pending.current;
            pending.current = null;
            if (!snippet) return;
            e.preventDefault();
            const ta = textareaRef.current;
            if (!ta) return;
            const { start, end } = saved.current ?? { start: ta.value.length, end: ta.value.length };
            onEdit(insertBlock(ta.value, start, end, mathBlock(snippet.tex), snippet.select ?? snippet.tex));
          }}
        >
          <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
            Formulas — or type $$ … $$
          </DropdownMenuLabel>
          {MATH_SNIPPETS.map((s) => (
            <DropdownMenuItem key={s.label} onSelect={() => (pending.current = s)}>
              {s.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const BTN = cn("text-muted-foreground hover:bg-accent hover:text-foreground rounded p-1");
