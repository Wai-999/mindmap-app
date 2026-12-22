// Lock and layers (3-1, C13-slim). A locked idea stays where it is, at its size: it
// can't be dragged, resized or deleted, but can still be selected, edited and styled.
// Layers use React Flow's own top-level zIndex (absent = 0; ties drawn in map order),
// so Bring to front / Send to back never reorder nodes[], which keeps the outline and
// export order.

import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getSubtreeIds } from "@/lib/mindmap/tree-utils";

export function isLocked(node: Pick<MindmapNode, "data">): boolean {
  return node.data.locked === true;
}

function samePlace(a: MindmapNode, b: MindmapNode): boolean {
  return a.position.x === b.position.x && a.position.y === b.position.y && a.width === b.width && a.height === b.height;
}

/**
 * `after` with every idea that was locked in `before` back where it was, at its size —
 * whatever an edit did around it (making room, Tidy, Arrange, a branch drag, re-parent).
 * The same array when nothing needed putting back.
 */
export function keepLockedInPlace(before: MindmapNode[], after: MindmapNode[]): MindmapNode[] {
  if (before === after) return after;
  let locked: Map<string, MindmapNode> | null = null;
  for (const n of before) if (isLocked(n)) (locked ??= new Map()).set(n.id, n);
  if (!locked) return after;
  let changed = false;
  const kept = after.map((n) => {
    const was = locked.get(n.id);
    if (!was || n === was || samePlace(n, was)) return n;
    changed = true;
    const back: MindmapNode = { ...n, position: was.position };
    if (was.width === undefined) delete back.width;
    else back.width = was.width;
    if (was.height === undefined) delete back.height;
    else back.height = was.height;
    return back;
  });
  return changed ? kept : after;
}

const layer = (n: MindmapNode) => n.zIndex ?? 0;

// How the canvas stacks ideas: by layer, then map order (later on top).
type Stacked = { node: MindmapNode; index: number };
const below = (a: Stacked, b: Stacked) => layer(a.node) - layer(b.node) || a.index - b.index;

function split(nodes: MindmapNode[], ids: string[]) {
  const chosen = new Set(ids);
  // Frames (3-3) have their own place under every idea (frameZ): never moved by these,
  // and never what an idea is put above or below.
  const stacked = nodes.map((node, index) => ({ node, index })).filter((s) => s.node.data.frame !== true);
  // Their own order among themselves stays.
  const mine = stacked.filter((s) => chosen.has(s.node.id)).sort(below);
  const others = stacked.filter((s) => !chosen.has(s.node.id)).sort(below);
  return { mine, others };
}

/** New layers putting these ideas above all others, or null if they already are. */
export function bringToFront(nodes: MindmapNode[], ids: string[]): Record<string, number> | null {
  const { mine, others } = split(nodes, ids);
  if (mine.length === 0 || others.length === 0) return null;
  const topmost = others[others.length - 1];
  if (below(topmost, mine[0]) < 0) return null;
  const top = layer(topmost.node);
  return Object.fromEntries(mine.map((s, i) => [s.node.id, top + 1 + i]));
}

/** New layers putting these ideas below all others (and their lines), or null if they already are. */
export function sendToBack(nodes: MindmapNode[], ids: string[]): Record<string, number> | null {
  const { mine, others } = split(nodes, ids);
  if (mine.length === 0 || others.length === 0) return null;
  const lowest = others[0];
  if (below(mine[mine.length - 1], lowest) < 0) return null;
  const bottom = layer(lowest.node);
  return Object.fromEntries(mine.map((s, i) => [s.node.id, bottom - mine.length + i]));
}

export interface Removal {
  /** Every idea to remove. */
  remove: Set<string>;
  /** The chosen ideas that go. */
  removed: string[];
  /** Locked ideas that stay: chosen ones, and ones inside branches that go. */
  kept: number;
}

/**
 * What deleting these ideas removes. A locked idea is never removed: chosen, it stays
 * with its branch; inside another idea's branch, it stays and the rest goes.
 * `withBranches: false` is "Delete, keep its ideas" (only the chosen ones go).
 */
export function planRemoval(nodes: MindmapNode[], edges: MindmapEdge[], ids: string[], withBranches: boolean): Removal {
  const locked = new Set(nodes.filter(isLocked).map((n) => n.id));
  const exists = new Set(nodes.map((n) => n.id));
  // A frame (3-3) goes on its own: anything an older build hung off it stays.
  const frames = new Set(nodes.filter((n) => n.data.frame === true).map((n) => n.id));
  const remove = new Set<string>();
  const spared = new Set<string>();
  const removed: string[] = [];
  for (const id of ids) {
    if (!exists.has(id)) continue;
    if (locked.has(id)) {
      spared.add(id);
      continue;
    }
    removed.push(id);
    for (const sub of withBranches && !frames.has(id) ? getSubtreeIds(edges, id) : [id]) {
      if (locked.has(sub)) spared.add(sub);
      else remove.add(sub);
    }
  }
  return { remove, removed, kept: spared.size };
}
