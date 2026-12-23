import type { MindmapNode, MindmapEdge } from "@/types/mindmap";
import { getChildIds, getRootNodes, isRootNode } from "@/lib/mindmap/tree-utils";
import { isBlack, isNoteColor, NODE_COLORS } from "@/lib/mindmap/defaults";

// Shared by editor-store's addChildNode and the Markdown importer (which builds the
// same tree shape incrementally). Children of the root each start a new branch color;
// deeper descendants inherit their branch's color so a whole subtree reads as one
// color-coded limb.
export function resolveNewNodeColor(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  parentId: string,
): string {
  const parent = nodes.find((n) => n.id === parentId);
  if (!parent) return NODE_COLORS[0];

  if (isRootNode(edges, parentId)) {
    const siblingCount = getChildIds(edges, parentId).length;
    return NODE_COLORS[siblingCount % NODE_COLORS.length];
  }
  return parent.data.color ?? NODE_COLORS[0];
}

// A new primary idea (root) has no parent to inherit a color from — cycle through the
// palette by how many roots already exist, separate from resolveNewNodeColor's
// parent-keyed logic above (roots aren't siblings of anything).
export function resolveNewRootColor(nodes: MindmapNode[], edges: MindmapEdge[]): string {
  return NODE_COLORS[getRootNodes(nodes, edges).length % NODE_COLORS.length];
}

/**
 * A colour as it's drawn thin on the canvas or a card — lines, dots, outlines, text.
 * Black follows the theme (--node-black: near-white in the dark), or it would vanish on
 * the dark canvas; exports use the light theme, so there it's always black. A sticky
 * note's paper uses the stored colour itself: black paper is black in both.
 */
export function inkColor(color: string): string;
export function inkColor(color: string | undefined): string | undefined;
export function inkColor(color: string | undefined): string | undefined {
  return isBlack(color) ? "var(--node-black)" : color;
}

// A branch line takes its parent's colour — except from a sticky note in pastel
// paper colour, which would draw a near-invisible line on a light canvas; that
// branch takes its child's (palette) colour instead. Notes in a palette colour
// (every note made before paper colours existed) keep their look.
export function branchStrokeColor(
  source: MindmapNode["data"] | undefined,
  target: MindmapNode["data"] | undefined,
): string {
  const fallback = "var(--muted-foreground)";
  if (source?.sticky && isNoteColor(source.color)) return inkColor(target?.color) ?? fallback;
  return inkColor(source?.color) ?? fallback;
}
