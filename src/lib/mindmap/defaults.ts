import type { MindmapContent } from "@/types/mindmap";

// The branch palette, with names so the picker can say what each colour is
// (screen readers, tooltips) instead of reading out hex codes. Order and hexes are
// load-bearing: new branches cycle through NODE_COLORS by index, and saved maps
// store these exact hex strings.
export const NODE_SWATCHES = [
  { hex: "#6366f1", name: "Indigo" },
  { hex: "#ec4899", name: "Pink" },
  { hex: "#f59e0b", name: "Amber" },
  { hex: "#10b981", name: "Emerald" },
  { hex: "#3b82f6", name: "Blue" },
  { hex: "#8b5cf6", name: "Violet" },
  { hex: "#ef4444", name: "Red" },
  { hex: "#14b8a6", name: "Teal" },
] as const;

export type NodeColor = (typeof NODE_SWATCHES)[number]["hex"];

export const NODE_COLORS: readonly NodeColor[] = NODE_SWATCHES.map((s) => s.hex);

// Black is only ever chosen, never handed out: it's in the pickers but not in
// NODE_COLORS, so new branches keep cycling through the same 8 colours.
export const BLACK = "#000000";
export const PICKER_SWATCHES = [...NODE_SWATCHES, { hex: BLACK, name: "Black" }] as const;

export function isBlack(color: string | null | undefined): boolean {
  return color?.toLowerCase() === BLACK;
}

// Sticky-note paper colours: soft pastels that always take dark text (asserted in
// tests). Separate from the branch palette, which stays available under "More
// colours" in a note's picker. Strict #rrggbb so equality checks are exact.
export const NOTE_SWATCHES = [
  { hex: "#fff3a3", name: "Yellow" },
  { hex: "#ffd8b5", name: "Peach" },
  { hex: "#ffcce0", name: "Pink" },
  { hex: "#c8f0d8", name: "Mint" },
  { hex: "#c5e4ff", name: "Sky" },
  { hex: "#e1d5ff", name: "Lavender" },
  { hex: "#e5e7eb", name: "Grey" },
] as const;

export type NoteColor = (typeof NOTE_SWATCHES)[number]["hex"];

export const NOTE_COLORS: readonly NoteColor[] = NOTE_SWATCHES.map((s) => s.hex);
export const NOTE_DEFAULT_COLOR: NoteColor = NOTE_SWATCHES[0].hex;
export const NOTE_DEFAULT_SIZE = 180;

const NOTE_COLOR_SET: ReadonlySet<string> = new Set(NOTE_COLORS);
export function isNoteColor(color: string | null | undefined): boolean {
  return !!color && NOTE_COLOR_SET.has(color.toLowerCase());
}

export const DEFAULT_NODE_WIDTH = 180;
export const DEFAULT_NODE_HEIGHT = 44;

export function createSeedContent(rootLabel = "Main Idea"): MindmapContent {
  return {
    nodes: [
      {
        id: "root",
        type: "mindmapNode",
        position: { x: 0, y: 0 },
        data: { label: rootLabel, color: NODE_COLORS[0] },
      },
    ],
    edges: [],
  };
}
