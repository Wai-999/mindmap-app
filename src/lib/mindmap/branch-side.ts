import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getParentId, getChildIds } from "@/lib/mindmap/tree-utils";
import { getTreeLayoutModes, getVerticalBranches, type VerticalSide } from "@/lib/mindmap/edge-docking";
import { getNodeSize } from "@/lib/mindmap/node-size";

export type BranchSide = "left" | "right";
export type { VerticalSide };

// The one rule for "which side of its parent is this node on", shared by every
// helper below and by addChildNode's drop-point inference (it used to be repeated
// inline in four places). Compares top-left x, the convention every existing map and
// the tree layout were built on.
export function sideOf(node: { position: { x: number } }, parent: { position: { x: number } }): BranchSide {
  return node.position.x < parent.position.x ? "left" : "right";
}

// Which side of ITS OWN parent a node currently sits on — the single source of truth
// for "which direction is this branch growing," derived from position rather than
// stored separately, so manually dragging a node to the other side of its parent just
// works without any explicit "flip side" action. Nodes with no parent (forest roots)
// have no side of their own; callers only ask this for a node that already has one.
export function getNodeBranchSide(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  nodeId: string,
): BranchSide {
  const parentId = getParentId(edges, nodeId);
  const parent = parentId ? nodes.find((n) => n.id === parentId) : null;
  const node = nodes.find((n) => n.id === nodeId);
  if (!parent || !node) return "right";
  return sideOf(node, parent);
}

// Which side a NEW child of parentId should be placed on. A root's direct children
// alternate left/right (first child keeps the existing rightward convention); a
// non-root parent's children all continue the same direction its own branch already
// established, so a subtree that started left keeps growing left rather than
// alternating internally.
export function pickChildSide(nodes: MindmapNode[], edges: MindmapEdge[], parentId: string): BranchSide {
  const grandparentId = getParentId(edges, parentId);
  if (grandparentId) return getNodeBranchSide(nodes, edges, parentId);

  const parent = nodes.find((n) => n.id === parentId);
  if (!parent) return "right";
  // Vertical branches (3-4) grow up or down, not to a side: they don't count here.
  const vertical = getVerticalBranches(nodes, edges);
  const sideChildIds = getChildIds(edges, parentId).filter((id) => !vertical.has(id));
  const rightCount = sideChildIds.filter((id) => {
    const child = nodes.find((n) => n.id === id);
    return !child || sideOf(child, parent) === "right";
  }).length;
  const leftCount = sideChildIds.length - rightCount;
  return rightCount <= leftCount ? "right" : "left";
}

// How many of parentId's existing children already sit on the given side — used to
// stack a new same-side sibling below the others without overlapping, independent of
// however many are stacked on the opposite side.
export function countChildrenOnSide(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  parentId: string,
  side: BranchSide,
): number {
  const parent = nodes.find((n) => n.id === parentId);
  if (!parent) return 0;
  const vertical = getVerticalBranches(nodes, edges);
  return getChildIds(edges, parentId).filter((id) => {
    const child = nodes.find((n) => n.id === id);
    if (!child || vertical.has(id)) return false;
    return sideOf(child, parent) === side;
  }).length;
}

/**
 * Which stack of its parent's children a child is in — siblings in the same stack
 * line up, make room for each other and trade places; different stacks never touch.
 * A main idea's children: its left stack, its right stack, and the rows of its
 * vertical branches above and below (3-4). Elsewhere: one stack per side in a
 * left-right tree (axis "y"), one row in a top-to-bottom one (axis "x").
 */
export function stackKey(
  vertical: Map<string, VerticalSide>,
  node: { id: string; position: { x: number } },
  parent: { position: { x: number } },
  axis: "x" | "y",
): string {
  return vertical.get(node.id) ?? (axis === "x" ? "row" : sideOf(node, parent));
}

export type RootRegion = BranchSide | VerticalSide | "over";

interface Box {
  position: { x: number; y: number };
  width: number;
  height: number;
}

/**
 * Where a main idea's child sits around it: wholly to its right or left, else (in its
 * column) wholly above or below — "over" when it overlaps the main idea itself. A
 * drag that moves a child into a different region than it started in turns it into
 * that kind of branch (3-4: see settleBranches); one that stays in its region
 * changes nothing, so a vertical branch's outer ideas (which reach past the main
 * idea's sides) can be nudged without becoming side branches.
 */
export function regionAround(child: Box, root: Box): RootRegion {
  if (child.position.x >= root.position.x + root.width) return "right";
  if (child.position.x + child.width <= root.position.x) return "left";
  if (child.position.y + child.height <= root.position.y) return "up";
  if (child.position.y >= root.position.y + root.height) return "down";
  return "over";
}

/** The idea's data without a vertical-branch mark (3-4) — for one that now hangs elsewhere. */
export function withoutBranch<T extends { branch?: VerticalSide }>(data: T): T {
  const next = { ...data };
  delete next.branch;
  return next;
}

function boxOf(node: MindmapNode): Box {
  return { position: node.position, ...getNodeSize(node) };
}

/**
 * At a drag's start (3-4): where each of these ideas sits around its main idea — only
 * for a main idea's direct children, under a main idea reading left-right (the only
 * place a vertical branch counts).
 */
export function rootRegions(nodes: MindmapNode[], edges: MindmapEdge[], ids: string[]): Record<string, RootRegion> {
  const modes = getTreeLayoutModes(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: Record<string, RootRegion> = {};
  for (const id of ids) {
    const node = byId.get(id);
    const parentId = getParentId(edges, id);
    const parent = parentId ? byId.get(parentId) : undefined;
    if (!node || !parent || getParentId(edges, parent.id) || modes.get(parent.id) !== "LR") continue;
    out[id] = regionAround(boxOf(node), boxOf(parent));
  }
  return out;
}

/**
 * After the drag: each idea now in a different region than it started in becomes
 * that kind of branch — up/down, or a side branch (null). Ideas that stayed in their
 * region, landed over the main idea, or already are that kind are left out.
 */
export function settledBranches(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  start: Record<string, RootRegion>,
): Map<string, VerticalSide | null> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const changes = new Map<string, VerticalSide | null>();
  for (const [id, before] of Object.entries(start)) {
    const node = byId.get(id);
    const parentId = getParentId(edges, id);
    const parent = parentId ? byId.get(parentId) : undefined;
    if (!node || !parent) continue;
    const now = regionAround(boxOf(node), boxOf(parent));
    if (now === before || now === "over") continue;
    const branch = now === "up" || now === "down" ? now : null;
    if ((node.data.branch ?? null) !== branch) changes.set(id, branch);
  }
  return changes;
}
