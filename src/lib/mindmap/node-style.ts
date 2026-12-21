import { hasMyanmar } from "@/lib/i18n/script";
import { POLYGON_SHAPES } from "@/lib/mindmap/shapes";
import type { MindmapNodeData, NodeSize } from "@/types/mindmap";

// Text size that actually tracks a node's own rendered height, rather than staying
// frozen at whatever the small/medium/large preset picked when the node was created
// — otherwise dragging a node much bigger via NodeResizer leaves its label looking
// tiny and lost inside the now-much-larger box. Linear fit anchored to the preset
// sizes' own typical heights (small ~36px → 12px text, large ~76px → 18px text),
// then keeps extrapolating past them as the box grows or shrinks.
export function dynamicFontSize(height: number): number {
  return Math.min(96, Math.max(11, height * 0.2 + 4));
}

export const DARK_TEXT = "#1f2937";
export const LIGHT_TEXT = "#ffffff";

function parseHex(hex: string): [number, number, number] | null {
  // #rgb, #rgba, #rrggbb or #rrggbbaa (alpha ignored: the fill is drawn opaque).
  const m = /^#(?:([0-9a-f]{3})[0-9a-f]?|([0-9a-f]{6})(?:[0-9a-f]{2})?)$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1] ? [...m[1]].map((c) => c + c).join("") : m[2];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

// WCAG 2.x relative luminance: sRGB channels linearised, then weighted by how
// bright each primary looks to the eye.
function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1–21) between two #rgb/#rrggbb colours; NaN if either isn't one. */
export function contrastRatio(a: string, b: string): number {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return Number.NaN;
  const la = relativeLuminance(ca);
  const lb = relativeLuminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Text colour for a solid fill (sticky notes): whichever of dark grey or white
// actually has more WCAG contrast against it. The old perceived-brightness (YIQ)
// cut-off put white on mid-tone fills like emerald, teal, pink, blue and red,
// where dark text measurably reads better. Anything that isn't a hex colour
// keeps the old fallback (white).
export function readableTextColor(hex: string): string {
  const dark = contrastRatio(hex, DARK_TEXT);
  const light = contrastRatio(hex, LIGHT_TEXT);
  if (Number.isNaN(dark)) return LIGHT_TEXT;
  return dark >= light ? DARK_TEXT : LIGHT_TEXT;
}

// ---------------------------------------------------------------------------
// Sticky-note text size: the largest size (14–40px) at which the note's text
// still fits inside it, so a short word fills the note and a paragraph shrinks
// to fit — instead of the old height-only rule, which gave every 180px note
// 40px text however long it was.
//
// It's an estimate (no DOM measuring, so it's cheap and testable): characters
// are counted in "units" of an average semibold glyph, wrapped greedily by word.
// Burmese base letters are wider than Latin ones (×1.35) and its lines taller
// (1.6 vs 1.375, see myanmarTextProps); a run of Burmese can break between
// syllables, while a Latin word can't break and must fit on one line.

const STICKY_PAD_PX = 16; // the note's p-4
const STICKY_MIN_FONT = 14;
const STICKY_MAX_FONT = 40;
const AVG_GLYPH_EM = 0.56;
const SPACE_UNITS = 0.5;
const MYANMAR_WIDTH = 1.35;
// Greedy word wrap never fills a line exactly; leave a little slack.
const WRAP_SLACK = 0.92;
const MYANMAR_CHAR = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;
// Non-spacing/enclosing marks (Burmese medials, asat, many vowel signs) stack on
// the previous letter and take no width of their own.
const ZERO_WIDTH_MARK = /[\p{Mn}\p{Me}]/u;

function widthUnits(word: string): number {
  let units = 0;
  for (const ch of word) {
    if (ZERO_WIDTH_MARK.test(ch)) continue;
    units += MYANMAR_CHAR.test(ch) ? MYANMAR_WIDTH : 1;
  }
  return units;
}

// Rows one hard line needs at `capacity` units per row, or null if an unbreakable
// word is wider than a row.
function rowsFor(line: string, capacity: number): number | null {
  let rows = 1;
  let used = 0;
  for (const word of line.split(/ +/)) {
    if (!word) continue;
    const w = widthUnits(word);
    const start = used === 0 ? 0 : used + SPACE_UNITS;
    if (start + w <= capacity) {
      used = start + w;
    } else if (MYANMAR_CHAR.test(word)) {
      const total = start + w;
      const extra = Math.ceil(total / capacity) - 1;
      rows += extra;
      used = total - extra * capacity;
    } else {
      if (w > capacity) return null;
      rows += 1;
      used = w;
    }
  }
  return rows;
}

// An empty note shows a placeholder ("Type to enter text" / "Empty note") in a
// box only one line tall; at a modest size it fits without spilling out.
const STICKY_EMPTY_FONT = 24;

export function stickyFontSize(width: number, height: number, text: string): number {
  if (text.trim() === "") return Math.min(STICKY_EMPTY_FONT, fitFont(width, height, "Type to enter text"));
  return fitFont(width, height, text);
}

function fitFont(width: number, height: number, text: string): number {
  const innerW = Math.max(1, width - 2 * STICKY_PAD_PX) * WRAP_SLACK;
  const innerH = Math.max(1, height - 2 * STICKY_PAD_PX);
  const lineHeight = hasMyanmar(text) ? 1.6 : 1.375;
  const lines = text.split("\n");
  for (let f = STICKY_MAX_FONT; f > STICKY_MIN_FONT; f--) {
    const capacity = innerW / (AVG_GLYPH_EM * f);
    let rows = 0;
    for (const line of lines) {
      const r = rowsFor(line, capacity);
      if (r === null) {
        rows = Number.POSITIVE_INFINITY;
        break;
      }
      rows += r;
    }
    if (rows * lineHeight * f <= innerH) return f;
  }
  return STICKY_MIN_FONT;
}

/** Centre a note's text only while it reads as a short phrase (D7). */
export function stickyTextCentered(text: string): boolean {
  return !text.includes("\n") && text.length <= 60;
}

// ── The size a label is drawn at (W1.14) ────────────────────────────────────────
// One rule for the node renderer and the text-size control, so "Aa" shows the
// size you actually see and its steps start from it.

/** The small/medium/large presets' text classes (text-xs / text-sm / text-lg) in px. */
export const PRESET_FONT_PX: Record<NodeSize, number> = { small: 12, medium: 14, large: 18 };
export const MIN_FONT_SIZE = 10;
// 160 since 2b-8 (a corner drag can scale text up); older builds stop at 64.
export const MAX_FONT_SIZE = 160;

export function clampFontSize(px: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(px)));
}

export interface LabelSizeInput {
  data: Pick<MindmapNodeData, "fontSize" | "size" | "sticky" | "label">;
  width?: number;
  height?: number;
}

/**
 * The inline font size a label is drawn with, or undefined where its size preset's
 * CSS class applies. An explicit size wins; then a polygon's measured fit (passed
 * by the renderer as `fitted`); then a resized box drives it — a note fits its
 * text to the paper (`text` = what's being typed), anything else tracks the box's
 * height.
 */
export function labelFontSize(node: LabelSizeInput, opts: { text?: string; fitted?: number } = {}): number | undefined {
  if (node.data.fontSize != null) return node.data.fontSize;
  if (opts.fitted != null) return opts.fitted;
  if (node.width == null || node.height == null) return undefined;
  if (node.data.sticky) return stickyFontSize(node.width, node.height, opts.text ?? node.data.label);
  return dynamicFontSize(node.height);
}

/** The px size a label is drawn at — labelFontSize, or its preset's size. */
export function effectiveFontSize(node: LabelSizeInput, opts: { text?: string; fitted?: number } = {}): number {
  return labelFontSize(node, opts) ?? PRESET_FONT_PX[node.data.size ?? "medium"];
}

// An image node's width before anyone resizes it (it's content-sized at this preset).
// Shared by the node renderer and the layout maths (node-size.ts).
export const SIZE_IMAGE_WIDTH: Record<NodeSize, number> = { small: 150, medium: 240, large: 360 };

// ── Bold and alignment (2b-7) ───────────────────────────────────────────────────
// The whole label, never part of it (labels are plain text). Absent fields keep
// each kind's own look, so maps made before this draw exactly as they did.

export type LabelAlign = "left" | "center" | "right";
export const LABEL_ALIGN_CLASS: Record<LabelAlign, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};

type LabelLookData = Pick<MindmapNodeData, "bold" | "align" | "sticky" | "textOnly" | "shape" | "label">;

/** Whether the label is drawn bold: a sticky's text is bold unless turned off. */
export function labelBold(data: Pick<MindmapNodeData, "bold" | "sticky">): boolean {
  return data.bold ?? !!data.sticky;
}

/** The weight class for an explicit choice; none (the kind's own) when unset. */
export function labelWeightClass(data: Pick<MindmapNodeData, "bold">): string | undefined {
  return data.bold === true ? "font-semibold" : data.bold === false ? "font-normal" : undefined;
}

function isLabelAlign(value: unknown): value is LabelAlign {
  return value === "left" || value === "center" || value === "right";
}

/** Each kind's own alignment; null on a sticky, where it follows the text's length. */
function fixedDefaultAlign(data: LabelLookData): LabelAlign | null {
  if (data.sticky) return null;
  if (!data.textOnly && data.shape && POLYGON_SHAPES.has(data.shape)) return "center";
  return "left";
}

/** How the label is aligned now (`text`: a sticky's live text while typing). */
export function labelAlign(data: LabelLookData, text: string = data.label): LabelAlign {
  if (isLabelAlign(data.align)) return data.align;
  return fixedDefaultAlign(data) ?? (stickyTextCentered(text) ? "center" : "left");
}

/** The style change for "Bold" / ⌘B: flips it, storing nothing when it's the kind's own. */
export function boldPatch(data: Pick<MindmapNodeData, "bold" | "sticky">): Pick<MindmapNodeData, "bold"> {
  const next = !labelBold(data);
  return { bold: next === !!data.sticky ? undefined : next };
}

/** The style change for an alignment button: the kind's own alignment is stored as nothing. */
export function alignPatch(data: LabelLookData, align: LabelAlign): Pick<MindmapNodeData, "align"> {
  return { align: align === fixedDefaultAlign(data) ? undefined : align };
}

// ── Resizing (2b-8) ─────────────────────────────────────────────────────────────
// Freeform's corner: an idea card or text box scales as a whole — the box keeps its
// proportions and the text grows with its width, so lines break where they did.
// A sticky's paper resizes on its own; its text stays at its size (shrinking only
// if the paper gets too small for it). A shape whose text fits itself keeps doing
// that. Ideas resized before this keep drawing as they did until resized again.

/** The font for a box `width` wide that started at `startWidth` with `startFont`. */
export function scaledFontSize(startFont: number, startWidth: number, width: number): number {
  if (!(startWidth > 0) || !(width > 0)) return clampFontSize(startFont);
  return clampFontSize((startFont * width) / startWidth);
}

/** What a corner drag does to the text: scale it, keep it (a sticky), let a shape fit it, or nothing. */
export type ResizeTextMode = "scale" | "pin" | "fit";

export function resizeTextMode(
  data: Pick<MindmapNodeData, "sticky" | "textOnly" | "imageOnly" | "fileOnly" | "shape" | "fontSize">,
): ResizeTextMode | null {
  if (data.imageOnly || data.fileOnly) return null;
  if (data.sticky) return "pin";
  if (data.textOnly) return "scale";
  if (data.shape && POLYGON_SHAPES.has(data.shape) && data.fontSize == null) return "fit";
  return "scale";
}

/** "Fit to text": a resized idea card or text box goes back to wrapping its text. */
export function canFitToText(node: { width?: number | null; height?: number | null; data: Pick<MindmapNodeData, "sticky" | "imageOnly" | "fileOnly"> }): boolean {
  return node.width != null && node.height != null && !node.data.sticky && !node.data.imageOnly && !node.data.fileOnly;
}
