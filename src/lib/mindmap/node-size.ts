import type { MindmapNode } from "@/types/mindmap";
import { DEFAULT_NODE_HEIGHT, DEFAULT_NODE_WIDTH } from "@/lib/mindmap/defaults";

/**
 * A node's rendered size: React Flow's measurement once it has been on screen, else
 * an explicit (resized) size, else the default card size. Pure, so the layout and
 * docking maths can run on store nodes and in tests alike.
 */
export function getNodeSize(node: MindmapNode): { width: number; height: number } {
  return {
    width: node.measured?.width ?? node.width ?? DEFAULT_NODE_WIDTH,
    height: node.measured?.height ?? node.height ?? DEFAULT_NODE_HEIGHT,
  };
}
