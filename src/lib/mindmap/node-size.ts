import type { MindmapNode } from "@/types/mindmap";
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH, NOTE_DEFAULT_SIZE } from "@/lib/mindmap/defaults";
import { SIZE_IMAGE_WIDTH } from "@/lib/mindmap/node-style";
import { POLYGON_SHAPES, SHAPE_ASPECT, SHAPE_DEFAULT_WIDTH } from "@/lib/mindmap/shapes";

// A frame always has its own size; this is only for one that somehow lacks it.
const FRAME_FALLBACK = { width: 480, height: 320 };

// What a node of each kind measures before React Flow has measured it (an import, the
// outline view, tests): images at their S/M/L preset width (4:3 until the picture
// loads), file chips, bare text, sticky notes, drawn shapes, then ordinary cards.
function defaultSize(node: MindmapNode): { width: number; height: number } {
  const size = node.data.size ?? "medium";
  if (node.data.frame) return FRAME_FALLBACK;
  if (node.data.imageOnly) {
    const width = SIZE_IMAGE_WIDTH[size];
    return { width, height: Math.round((width * 3) / 4) };
  }
  if (node.data.fileOnly) return { width: 200, height: 52 };
  if (node.data.textOnly) return { width: 120, height: 32 };
  if (node.data.sticky) return { width: NOTE_DEFAULT_SIZE, height: NOTE_DEFAULT_SIZE };
  const shape = node.data.shape;
  if (shape && POLYGON_SHAPES.has(shape)) {
    const width = SHAPE_DEFAULT_WIDTH[size];
    return { width, height: Math.round(width * (SHAPE_ASPECT[shape] ?? 1)) };
  }
  return { width: DEFAULT_NODE_WIDTH, height: DEFAULT_NODE_HEIGHT };
}

/**
 * A node's rendered size: React Flow's measurement once it has been on screen, else
 * an explicit (resized) size, else what a node of its kind measures by default. Pure,
 * so the layout and docking maths can run on store nodes and in tests alike.
 */
export function getNodeSize(node: MindmapNode): { width: number; height: number } {
  const fallback =
    node.measured?.width != null && node.measured?.height != null ? null : defaultSize(node);
  return {
    width: node.measured?.width ?? node.width ?? fallback!.width,
    height: node.measured?.height ?? node.height ?? fallback!.height,
  };
}
