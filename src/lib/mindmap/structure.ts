import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getChildIds, getDescendantIds, getParentId, getSubtreeIds, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { generateEdgeId } from "@/lib/mindmap/id";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { sideOf, type BranchSide } from "@/lib/mindmap/branch-side";
import { getTreeLayoutModes, getVerticalBranches } from "@/lib/mindmap/edge-docking";

// Changing a map's structure by hand: dragging a branch, dropping an idea onto another
// to make it a child, deleting an idea but keeping what hangs off it.

/**
 * Ideas that ride along when `draggedIds` are dragged: every descendant (collapsed
 * ones too) that isn't itself being dragged — React Flow already moves those.
 */
export function dragFollowers(edges: MindmapEdge[], draggedIds: string[]): string[] {
  const dragged = new Set(draggedIds);
  const out = new Set<string>();
  for (const id of draggedIds) for (const d of getDescendantIds(edges, id)) if (!dragged.has(d)) out.add(d);
  return [...out];
}

/** False for itself, one of its own descendants (a loop), or the parent it already has. */
export function canReparent(edges: MindmapEdge[], id: string, newParentId: string | null): boolean {
  if (newParentId === id) return false;
  if (newParentId === getParentId(edges, id)) return false;
  return newParentId === null || !getDescendantIds(edges, id).includes(newParentId);
}

/**
 * `id`'s edges after moving it under `newParentId` (or making it a primary idea): its
 * old parent line goes, a plain link between the two is dropped (the new branch line
 * replaces it), and one new parent line is added. Callers check canReparent first.
 */
export function reparentEdges(edges: MindmapEdge[], id: string, newParentId: string | null): MindmapEdge[] {
  const kept = edges.filter((e) => {
    if (e.target === id && isHierarchyEdge(e)) return false;
    if (newParentId && !isHierarchyEdge(e)) {
      const pair = (e.source === id && e.target === newParentId) || (e.source === newParentId && e.target === id);
      if (pair) return false;
    }
    return true;
  });
  if (!newParentId) return kept;
  return [...kept, { id: generateEdgeId(newParentId, id), type: "mindmapEdge", source: newParentId, target: id }];
}

/**
 * Where the dragged idea's centre is, the idea under it that it would join — never
 * itself, one of its own descendants, the parent it already has, or a frame (3-3: an
 * idea dropped in a frame is just in it). The last match wins, as it's drawn on top.
 */
export function findDropTarget(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  draggedId: string,
  centre: { x: number; y: number },
  hidden: Set<string>,
): string | null {
  const excluded = new Set([draggedId, ...getDescendantIds(edges, draggedId)]);
  const currentParent = getParentId(edges, draggedId);
  let hit: string | null = null;
  for (const n of nodes) {
    if (excluded.has(n.id) || hidden.has(n.id) || n.id === currentParent || n.data.frame) continue;
    const { width, height } = getNodeSize(n);
    if (centre.x >= n.position.x && centre.x <= n.position.x + width && centre.y >= n.position.y && centre.y <= n.position.y + height) {
      hit = n.id;
    }
  }
  return hit;
}

const SLOT_GAP = 46; // same as Tidy's sibling gap
const FIRST_CHILD_GAP = 80; // parent → first child, like Tidy's generation gap

/**
 * Which way a new child of `parentId` goes: to a side (a left-right tree), down (a
 * top-to-bottom tree, or a vertical branch going down) or up (a vertical branch going
 * up — 3-4).
 */
export type ChildFlow = "side" | "down" | "up";

export function childFlow(nodes: MindmapNode[], edges: MindmapEdge[], parentId: string): ChildFlow {
  const vertical = getVerticalBranches(nodes, edges).get(parentId);
  if (vertical) return vertical;
  return getTreeLayoutModes(nodes, edges).get(parentId) === "TB" ? "down" : "side";
}

/**
 * The top-left spot for `nodeId` as the new last child of `parentId`: after the
 * parent's existing children on that side (below them in a left-right tree, to their
 * right in a top-to-bottom one or a vertical branch), past their whole branches so
 * nothing is covered. A main idea's vertical branches aren't on any side.
 */
export function nextChildSlot(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  parentId: string,
  nodeId: string,
  side: BranchSide,
  flow: ChildFlow,
): { x: number; y: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = byId.get(parentId)!;
  const moving = byId.get(nodeId)!;
  const p = getNodeSize(parent);
  const m = getNodeSize(moving);
  const rows = flow !== "side";
  const vertical = getVerticalBranches(nodes, edges);
  const siblings = getChildIds(edges, parentId)
    .filter((id) => id !== nodeId && (rows || !vertical.has(id)))
    .map((id) => byId.get(id))
    .filter((n): n is MindmapNode => !!n && (rows || sideOf(n, parent) === side));

  if (siblings.length === 0) {
    const centred = parent.position.x + (p.width - m.width) / 2;
    if (flow === "down") return { x: centred, y: parent.position.y + p.height + FIRST_CHILD_GAP };
    if (flow === "up") return { x: centred, y: parent.position.y - FIRST_CHILD_GAP - m.height };
    return {
      x: side === "right" ? parent.position.x + p.width + FIRST_CHILD_GAP : parent.position.x - FIRST_CHILD_GAP - m.width,
      y: parent.position.y + (p.height - m.height) / 2,
    };
  }

  // The far edge of the siblings' whole branches, along the stacking axis.
  const branchIds = siblings.flatMap((s) => getSubtreeIds(edges, s.id));
  const far = Math.max(
    ...branchIds.map((id) => {
      const n = byId.get(id);
      if (!n) return -Infinity;
      const size = getNodeSize(n);
      return rows ? n.position.x + size.width : n.position.y + size.height;
    }),
  );
  // In a row: lined up with the others — by their tops going down, by their bottoms
  // (the side facing the parent) going up.
  if (flow === "up") return { x: far + SLOT_GAP, y: Math.max(...siblings.map((s) => s.position.y + getNodeSize(s).height)) - m.height };
  if (rows) return { x: far + SLOT_GAP, y: Math.min(...siblings.map((s) => s.position.y)) };
  const x =
    side === "right"
      ? Math.min(...siblings.map((s) => s.position.x))
      : Math.max(...siblings.map((s) => s.position.x + getNodeSize(s).width)) - m.width;
  return { x, y: far + SLOT_GAP };
}

/** One way to turn a link into a branch: `childId` hangs from `parentId`. */
export type BranchOption = {
  parentId: string;
  childId: string;
  // The child already has a parent, so this moves it (the UI says so).
  move: boolean;
  // False when it would loop (the parent is inside the child's branch) or change nothing.
  allowed: boolean;
};

/** Both directions a plain link between two ideas could become a branch line. */
export function linkBranchOptions(edges: MindmapEdge[], edgeId: string): BranchOption[] {
  const link = edges.find((e) => e.id === edgeId);
  if (!link || isHierarchyEdge(link)) return [];
  return [
    [link.source, link.target],
    [link.target, link.source],
  ].map(([parentId, childId]) => ({
    parentId,
    childId,
    move: getParentId(edges, childId) !== null,
    allowed: canReparent(edges, childId, parentId),
  }));
}

/**
 * Edges after deleting `id` but keeping its children: each child hangs from `id`'s
 * parent instead (or becomes a primary idea if `id` was one). Links that touched `id`
 * go with it, and so does a plain link between the parent and a promoted child (the
 * new branch line replaces it — and would share its id).
 */
export function promoteChildrenEdges(edges: MindmapEdge[], id: string): MindmapEdge[] {
  const parentId = getParentId(edges, id);
  const children = getChildIds(edges, id);
  const promoted = new Set(children);
  const kept = edges.filter(
    (e) =>
      e.source !== id &&
      e.target !== id &&
      !(parentId && !isHierarchyEdge(e) &&
        ((e.source === parentId && promoted.has(e.target)) || (e.target === parentId && promoted.has(e.source)))),
  );
  if (!parentId) return kept;
  return [
    ...kept,
    ...children.map((c): MindmapEdge => ({ id: generateEdgeId(parentId, c), type: "mindmapEdge", source: parentId, target: c })),
  ];
}
