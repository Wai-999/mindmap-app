import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getChildIds, getHiddenIds, getParentId, getRootNodes, getSubtreeIds, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { getTreeLayoutModes, getVerticalBranches } from "@/lib/mindmap/edge-docking";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { stackKey, withoutBranch } from "@/lib/mindmap/branch-side";
import { generateEdgeId } from "@/lib/mindmap/id";
import { makeRoom } from "@/lib/mindmap/make-room";

// Keyboard structure editing in the outline (2a-10): the order of a parent's children
// is the order of their branch lines in `edges` (main ideas: the order of `nodes`) —
// the same order the outline, Markdown export and Tidy use.

type Plan = { nodes: MindmapNode[]; edges: MindmapEdge[] };
type Axis = "x" | "y";

const STACK_GAP = 24;

/** The outline's rows top to bottom (ideas inside a collapsed branch left out). */
export function visibleOutlineIds(nodes: MindmapNode[], edges: MindmapEdge[]): string[] {
  const hidden = getHiddenIds(nodes, edges);
  const ids: string[] = [];
  walkForestPreOrder(nodes, edges, (n) => {
    if (!hidden.has(n.id)) ids.push(n.id);
  });
  return ids;
}

/** The ideas listed alongside `id` (its parent's children, or the main ideas) and its place among them. */
function siblingsOf(nodes: MindmapNode[], edges: MindmapEdge[], id: string) {
  const parentId = getParentId(edges, id);
  const list = parentId ? getChildIds(edges, parentId) : getRootNodes(nodes, edges).map((n) => n.id);
  return { parentId, list, index: list.indexOf(id) };
}

/** Tab: the idea just above at the same level, which becomes the new parent. */
export function previousSiblingId(nodes: MindmapNode[], edges: MindmapEdge[], id: string): string | null {
  const { list, index } = siblingsOf(nodes, edges, id);
  return index > 0 ? list[index - 1] : null;
}

function axisOf(nodes: MindmapNode[], edges: MindmapEdge[], id: string): Axis {
  return getTreeLayoutModes(nodes, edges).get(id) === "TB" ? "x" : "y";
}

function extent(n: MindmapNode, axis: Axis): number {
  const size = getNodeSize(n);
  return axis === "y" ? size.height : size.width;
}

/** A branch's span along the stacking axis (cards' full sizes included). */
function branchSpan(nodes: MindmapNode[], ids: string[], axis: Axis) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cards = ids.map((i) => byId.get(i)).filter((n): n is MindmapNode => !!n);
  return {
    min: Math.min(...cards.map((n) => n.position[axis])),
    max: Math.max(...cards.map((n) => n.position[axis] + extent(n, axis))),
  };
}

function shift(nodes: MindmapNode[], ids: Set<string>, axis: Axis, by: number): MindmapNode[] {
  if (by === 0 || ids.size === 0) return nodes;
  return nodes.map((n) => (ids.has(n.id) ? { ...n, position: { ...n.position, [axis]: n.position[axis] + by } } : n));
}

/**
 * Shift+Tab: `id` moves out one level, to just after its old parent — in the order
 * and on the canvas (below the parent's branch, later siblings moved along to make
 * room). Out of a main idea it becomes a main idea itself, listed right after it,
 * where it is.
 */
export function planOutdent(nodes: MindmapNode[], edges: MindmapEdge[], id: string): Plan | null {
  const parentId = getParentId(edges, id);
  if (!parentId) return null;
  const withoutLine = edges.filter((e) => !(e.target === id && isHierarchyEdge(e)));
  const grandId = getParentId(edges, parentId);

  if (!grandId) {
    const found = nodes.find((n) => n.id === id)!;
    // A main idea of its own now: up/down (3-4) meant nothing without one above it.
    const node = found.data.branch ? { ...found, data: withoutBranch(found.data) } : found;
    const rest = nodes.filter((n) => n.id !== id);
    rest.splice(rest.findIndex((n) => n.id === parentId) + 1, 0, node);
    return { nodes: rest, edges: withoutLine };
  }

  return placeBranchAfter(nodes, withoutLine, id, grandId, parentId);
}

/**
 * Hangs the branch at `id` (it has no parent line yet) under `parentId`, right after
 * that parent's child `afterId`: next in the order, and on the canvas just past
 * afterId's branch, lined up with it — later siblings on that side move along to make
 * room. Used by Shift+Tab and by duplicate.
 */
export function placeBranchAfter(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  id: string,
  parentId: string,
  afterId: string,
): Plan {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const anchor = byId.get(afterId)!;
  const parent = byId.get(parentId)!;
  const axis = axisOf(nodes, edges, afterId);
  const branch = getSubtreeIds(edges, id);
  const own = branchSpan(nodes, branch, axis);
  const insertAt = branchSpan(nodes, getSubtreeIds(edges, afterId), axis).max + STACK_GAP;

  const vertical = getVerticalBranches(nodes, edges);
  const ownStack = stackKey(vertical, anchor, parent, axis);
  const later = getChildIds(edges, parentId)
    .map((c) => byId.get(c))
    .filter(
      (n): n is MindmapNode =>
        !!n &&
        n.id !== afterId &&
        n.id !== id &&
        stackKey(vertical, n, parent, axis) === ownStack &&
        n.position[axis] > anchor.position[axis],
    )
    .map((n) => n.id);
  let next = makeRoom(nodes, edges, later, insertAt, own.max - own.min, axis);
  // It joins afterId's stack: after a vertical branch (3-4), as one more in that row;
  // anywhere else, as an ordinary branch.
  const kind = vertical.has(afterId) ? anchor.data.branch : undefined;
  next = next.map((n) => {
    if (n.id !== id || n.data.branch === kind) return n;
    return { ...n, data: kind ? { ...n.data, branch: kind } : withoutBranch(n.data) };
  });

  // Line the branch up with afterId across the axis, and start it at insertAt.
  const head = byId.get(id)!;
  const cross: Axis = axis === "y" ? "x" : "y";
  const moving = new Set(branch);
  next = shift(next, moving, axis, insertAt - own.min);
  next = shift(next, moving, cross, anchor.position[cross] - head.position[cross]);

  const newLine: MindmapEdge = { id: generateEdgeId(parentId, id), type: "mindmapEdge", source: parentId, target: id };
  const nextEdges = edges.filter(
    // A plain link between the pair would share the new line's id: the branch line replaces it.
    (e) => isHierarchyEdge(e) || !((e.source === parentId && e.target === id) || (e.source === id && e.target === parentId)),
  );
  nextEdges.splice(nextEdges.findIndex((e) => isHierarchyEdge(e) && e.target === afterId) + 1, 0, newLine);
  return { nodes: next, edges: nextEdges };
}

/**
 * Alt+Up/Down: `id` swaps places with the idea above/below it at the same level — in
 * the order, and on the canvas when both stack on the same side (the two branches
 * trade places along the stack; the space they took up stays the same).
 */
export function planReorder(nodes: MindmapNode[], edges: MindmapEdge[], id: string, dir: "up" | "down"): Plan | null {
  const { parentId, list, index } = siblingsOf(nodes, edges, id);
  const otherId = list[dir === "up" ? index - 1 : index + 1];
  if (index < 0 || !otherId) return null;

  if (!parentId) {
    // Main ideas: their order is the order of `nodes`; separate trees keep their places.
    const next = [...nodes];
    const i = next.findIndex((n) => n.id === id);
    const j = next.findIndex((n) => n.id === otherId);
    [next[i], next[j]] = [next[j], next[i]];
    return { nodes: next, edges };
  }

  const nextEdges = [...edges];
  const i = nextEdges.findIndex((e) => isHierarchyEdge(e) && e.target === id);
  const j = nextEdges.findIndex((e) => isHierarchyEdge(e) && e.target === otherId);
  [nextEdges[i], nextEdges[j]] = [nextEdges[j], nextEdges[i]];

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = byId.get(parentId)!;
  const a = byId.get(id)!;
  const b = byId.get(otherId)!;
  // Along their own stack (a row of vertical branches runs across — 3-4); two
  // different stacks only trade places in the order.
  const axis = axisOf(nodes, edges, id);
  const vertical = getVerticalBranches(nodes, edges);
  if (stackKey(vertical, a, parent, axis) !== stackKey(vertical, b, parent, axis)) return { nodes, edges: nextEdges };

  const [first, second] = a.position[axis] <= b.position[axis] ? [a, b] : [b, a];
  const firstIds = getSubtreeIds(edges, first.id);
  const secondIds = getSubtreeIds(edges, second.id);
  const f = branchSpan(nodes, firstIds, axis);
  const s = branchSpan(nodes, secondIds, axis);
  const gap = Math.max(s.min - f.max, STACK_GAP);
  let next = shift(nodes, new Set(secondIds), axis, f.min - s.min);
  next = shift(next, new Set(firstIds), axis, f.min + (s.max - s.min) + gap - f.min);
  return { nodes: next, edges: nextEdges };
}
