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
