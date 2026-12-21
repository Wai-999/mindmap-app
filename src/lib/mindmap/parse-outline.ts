// Turns pasted or imported text into an outline: one item per idea, with its depth,
// and any note or to-do tick that came with it. Forgiving on purpose — text arrives
// from Notes, Word, web pages and chats in every list style, Burmese included.
//
//   # Heading / ## Sub-heading          → levels
//   - * + • ◦ ▪ ‣  bullets              → items, indentation = depth
//   1. 1)  ၁။ ၁. ၁)  numbers            → items (the number is dropped)
//   - [ ] / - [x]  check boxes          → items with a to-do (done or not)
//   a line indented under an item        → that item's note
//   plain lines (no markers anywhere)    → items, indentation = depth
//
// Lines that can't be an idea (rules, code fences, an empty bullet) are counted in
// `skipped` so the caller can say so.

export interface OutlineItem {
  depth: number;
  label: string;
  note?: string;
  task?: { done: boolean };
}

export interface ParsedOutline {
  items: OutlineItem[];
  skipped: number;
}

const LABEL_MAX = 2000;
const NOTE_MAX = 10_000;
const TAB = "    ";

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
// Bullet, Western number or Myanmar number (၀–၉ then ။ . or )), then a space.
const MARKER = /^(?:[-*+•◦▪‣]|\d{1,4}[.)]|[\u1040-\u1049]{1,4}[\u104B.)])\s+/;
const CHECKBOX = /^\[( |x|X)\]\s+/;
// Only a marker, nothing after it: an empty bullet.
const BARE_MARKER = /^(?:[-*+•◦▪‣]|\d{1,4}[.)]|[\u1040-\u1049]{1,4}[\u104B.)])$/;
const RULE = /^(?:[-*_]\s*){3,}$/;
const FENCE = /^(?:```|~~~)/;

function indentOf(line: string): number {
  return /^\s*/.exec(line)![0].length;
}

// Our own Markdown export escapes these; read them back as plain characters.
function unescape(text: string): string {
  return text.replace(/\\([*_`[\]\\])/g, "$1");
}

function cleanLabel(text: string): string {
  return unescape(text.replace(/\s+/g, " ").trim()).slice(0, LABEL_MAX);
}

type Line =
  | { type: "heading"; level: number; text: string }
  | { type: "item"; indent: number; text: string; task?: { done: boolean } }
  | { type: "plain"; indent: number; text: string }
  | { type: "skip" };

function classify(raw: string): Line {
  const trimmed = raw.trim();
  if (RULE.test(trimmed) || BARE_MARKER.test(trimmed)) return { type: "skip" };
  const heading = HEADING.exec(trimmed);
  if (heading && indentOf(raw) < 4) return { type: "heading", level: heading[1].length, text: heading[2] };
  const indent = indentOf(raw);
  const marker = MARKER.exec(trimmed);
  if (marker) {
    let text = trimmed.slice(marker[0].length);
    const box = CHECKBOX.exec(text);
    let task: { done: boolean } | undefined;
    if (box) {
      task = { done: box[1] !== " " };
      text = text.slice(box[0].length);
    }
    return { type: "item", indent, text, ...(task ? { task } : {}) };
  }
  return { type: "plain", indent, text: trimmed };
}

/** The indent step this text uses (2 for our own export, often 4 or a tab). */
function indentUnit(indents: number[]): number {
  const steps = indents.filter((n) => n > 0);
  return steps.length > 0 ? Math.min(...steps) : 2;
}

export function parseOutline(text: string): ParsedOutline {
  const rawLines = text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, TAB).split("\n");

  let skipped = 0;
  let inFence = false;
  const lines: { raw: string; line: Exclude<Line, { type: "skip" }> }[] = [];
  for (const raw of rawLines) {
    if (FENCE.test(raw.trim())) {
      inFence = !inFence;
      skipped++;
      continue;
    }
    if (inFence) {
      if (raw.trim()) skipped++;
      continue;
    }
    if (!raw.trim()) continue;
    const line = classify(raw);
    if (line.type === "skip") skipped++;
    else lines.push({ raw, line });
  }

  const hasMarkers = lines.some((l) => l.line.type !== "plain");
  const minHeading = Math.min(7, ...lines.map((l) => (l.line.type === "heading" ? l.line.level : 7)));
  // Indents of the lines that become items: a marker list's notes don't count.
  const itemIndents = lines
    .filter((l) => l.line.type === "item" || (!hasMarkers && l.line.type === "plain"))
    .map((l) => (l.line as { indent: number }).indent);
  const baseIndent = itemIndents.length > 0 ? Math.min(...itemIndents) : 0;
  const unit = indentUnit(itemIndents.map((n) => n - baseIndent));

  const items: OutlineItem[] = [];
  let headingBase = 0; // items under a heading sit one level below it
  let lastIndent = -1; // raw indent of the last item (for note lines)

  const push = (depth: number, label: string, task?: { done: boolean }) => {
    const previous = items.length > 0 ? items[items.length - 1].depth : -1;
    // Never deeper than one level below the idea above it (a gap in indentation
    // would otherwise leave an idea without a parent).
    items.push({ depth: Math.max(0, Math.min(depth, previous + 1)), label, ...(task ? { task } : {}) });
  };

  for (const { line } of lines) {
    if (line.type === "heading") {
      const label = cleanLabel(line.text);
      if (!label) {
        skipped++;
        continue;
      }
      const depth = line.level - minHeading;
      push(depth, label);
      headingBase = items[items.length - 1].depth + 1;
      lastIndent = -1;
      continue;
    }

    // A plain line indented under an item in a marker list is that item's note.
    if (line.type === "plain" && hasMarkers) {
      const owner = items[items.length - 1];
      if (owner && lastIndent >= 0 && line.indent > lastIndent) {
        const note = owner.note ? `${owner.note}\n${line.text}` : line.text;
        owner.note = note.slice(0, NOTE_MAX);
        continue;
      }
    }

    const label = cleanLabel(line.text);
    if (!label) {
      skipped++;
      continue;
    }
    const level = Math.round(Math.max(0, line.indent - baseIndent) / unit);
    push(headingBase + level, label, line.type === "item" ? line.task : undefined);
    lastIndent = line.indent;
  }

  return { items, skipped };
}
