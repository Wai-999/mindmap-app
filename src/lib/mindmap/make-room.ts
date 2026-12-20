import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getSubtreeIds } from "@/lib/mindmap/tree-utils";

export type StackAxis = "x" | "y";

export const MAKE_ROOM_GAP = 16;

/**
 * Opens a slot for a node about to be inserted into a stack of siblings: the
 * siblings that come after the insert point (`laterIds`), each with its whole
 * subtree, move along `axis` by exactly what the first of them is short of clearing
 * the newcomer (`insertAt + newSize + gap`). They keep their spacing among
 * themselves, siblings before the insert point never move, and if there's already
 * room nothing moves at all (the same array comes back).
 */
export function makeRoom(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  laterIds: string[],
  insertAt: number,
  newSize: number,
  axis: StackAxis,
  gap = MAKE_ROOM_GAP,
): MindmapNode[] {
  const later = new Set(laterIds);
  const starts = nodes.filter((n) => later.has(n.id)).map((n) => n.position[axis]);
  if (starts.length === 0) return nodes;

  const shortfall = insertAt + newSize + gap - Math.min(...starts);
  if (shortfall <= 0) return nodes;

  const moving = new Set(laterIds.flatMap((id) => getSubtreeIds(edges, id)));
  return nodes.map((n) =>
    moving.has(n.id) ? { ...n, position: { ...n.position, [axis]: n.position[axis] + shortfall } } : n,
  );
}
