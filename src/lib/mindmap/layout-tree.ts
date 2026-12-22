import { tree as d3Tree, stratify } from "d3-hierarchy";

import type { MindmapNode, MindmapEdge } from "@/types/mindmap";
import { getParentId, getChildIds, getSubtreeIds, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { getNodeBranchSide, stackKey } from "@/lib/mindmap/branch-side";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { getTreeLayoutModes, getVerticalBranches } from "@/lib/mindmap/edge-docking";
import {
  classifyRoots,
  placeSatellites,
  placeTrees,
  sizeLookup as boxSizeLookup,
  type NodePositions,
} from "@/lib/mindmap/layout-forest";

export type LayoutDirection = "LR" | "TB";
export type { NodePositions };

// Generations: at least this pitch for ordinary cards (as always), and never less than
// the previous generation's widest card plus a clear gap — a wide root or a long label
// must not overlap its children (branch lines would hook backwards into them).
const DEPTH_SPACING = 260;
const MIN_DEPTH_GAP = 80;
// Box-to-box gaps along the breadth axis. Siblings: 46 keeps ordinary 44px cards at
// their familiar 90px pitch and leaves room for a selected card's "+ above/below"
// buttons (they sit 36px out). Cousins (neighbours under different parents) get more,
// so each family reads as a group.
export const SIBLING_GAP = 46;
export const COUSIN_GAP = 64;

interface FlatNode {
  id: string;
  parentId: string | null;
}

type SizeOf = (id: string) => { breadth: number; depth: number };

function sizeLookup(subNodes: MindmapNode[], direction: LayoutDirection): SizeOf {
  const sizes = new Map(subNodes.map((n) => [n.id, getNodeSize(n)]));
  return (id) => {
    const size = sizes.get(id) ?? { width: 0, height: 0 };
    // LR: siblings stack vertically (breadth = height), generations step right (depth = width).
    return direction === "LR"
      ? { breadth: size.height, depth: size.width }
      : { breadth: size.width, depth: size.height };
  };
}

// Lays out a single tree (one root + its descendants) at the root's own origin.
// `mirrored` (LR only) grows the tree leftwards: each generation's cards are
// right-aligned on the side facing their parent, so every branch line enters at the
// same x — the exact mirror of the left-aligned right-hand side.
function layoutOneTree(
  subNodes: MindmapNode[],
  subEdges: MindmapEdge[],
  direction: LayoutDirection,
  mirrored = false,
): NodePositions {
  const sizeOf = sizeLookup(subNodes, direction);
  const flat: FlatNode[] = subNodes.map((n) => ({ id: n.id, parentId: getParentId(subEdges, n.id) }));
  const stratified = stratify<FlatNode>()
    .id((d) => d.id)
    .parentId((d) => d.parentId)(flat);

  // Order-stable: siblings keep the order they're in on screen (top to bottom, or
  // left to right for a top-to-bottom tree), ties broken by their order in the tree —
  // so an idea inserted between two siblings stays between them instead of jumping
  // to the end, and tidying twice changes nothing.
  const along = new Map(subNodes.map((n) => [n.id, direction === "LR" ? n.position.y : n.position.x]));
  const siblingIndex = new Map<string, number>();
  for (const n of subNodes) getChildIds(subEdges, n.id).forEach((childId, i) => siblingIndex.set(childId, i));
  stratified.sort(
    (a, b) =>
      (along.get(a.data.id) ?? 0) - (along.get(b.data.id) ?? 0) ||
      (siblingIndex.get(a.data.id) ?? 0) - (siblingIndex.get(b.data.id) ?? 0),
  );

  // Breadth: with a 1px node size, d3 places neighbours exactly `separation` px apart
  // centre to centre — their half-extents plus the sibling or cousin gap.
  const layout = d3Tree<FlatNode>()
    .nodeSize([1, 1])
    .separation(
      (a, b) =>
        (sizeOf(a.data.id).breadth + sizeOf(b.data.id).breadth) / 2 +
        (a.parent === b.parent ? SIBLING_GAP : COUSIN_GAP),
    );
  const laidOut = layout(stratified);

  // Depth: each generation starts past the previous generation's deepest card.
  const generationDepth: number[] = [];
  laidOut.each((node) => {
    generationDepth[node.depth] = Math.max(generationDepth[node.depth] ?? 0, sizeOf(node.data.id).depth);
  });
  const generationStart = [0];
  for (let d = 1; d < generationDepth.length; d++) {
    generationStart[d] = generationStart[d - 1] + Math.max(DEPTH_SPACING, generationDepth[d - 1] + MIN_DEPTH_GAP);
  }

  const root = sizeOf(laidOut.data.id);
  const positions: NodePositions = {};
  laidOut.each((node) => {
    const size = sizeOf(node.data.id);
    // d3's x is a breadth CENTRE line; positions are top-left corners. Offsetting by the
    // root's half-extent keeps the root at 0 and leaves default-size output unchanged.
    const breadth = node.x + (root.breadth - size.breadth) / 2;
    const depth = mirrored
      ? root.depth - generationStart[node.depth] - size.depth
      : generationStart[node.depth];
    positions[node.data.id] = direction === "LR" ? { x: depth, y: breadth } : { x: breadth, y: depth };
  });
  return positions;
}

// LR only: lays out a root's right-side children and left-side children as two
// independent single-direction trees (layoutOneTree above), the left one mirrored, and
// recenters both on the root's own breadth position before combining — so Tidy Layout
// preserves whichever side each direct child is already on (from the smart
// auto-placement add-child gesture, or from manually dragging one across) instead of
// silently collapsing every child back onto the right, which used to undo that
// structure every time. Falls back to the plain single-direction layout when the root
// has no left children at all — the overwhelmingly common case, and one extra
// full layoutOneTree call isn't worth paying for when it wouldn't change anything.
// `forcedLeft` (the balanced layout) overrides which direct children go left.
function layoutOneTreeLR(
  rootId: string,
  allNodes: MindmapNode[],
  allEdges: MindmapEdge[],
  forcedLeft?: Set<string>,
): NodePositions {
  // Vertical branches (3-4) are laid out on their own below; the sides are laid out
  // exactly as before from the main idea and its side branches alone (a map without
  // vertical branches takes the very same path).
  const { up, down } = verticalChildren(rootId, allNodes, allEdges);
  if (up.length === 0 && down.length === 0) return layoutSidesLR(rootId, allNodes, allEdges, forcedLeft);
  const sideIds = new Set(getSubtreeIds(allEdges, rootId));
  for (const id of [...up, ...down]) for (const d of getSubtreeIds(allEdges, id)) sideIds.delete(d);
  const sides = layoutSidesLR(
    rootId,
    allNodes.filter((n) => sideIds.has(n.id)),
    allEdges.filter((e) => sideIds.has(e.source) && sideIds.has(e.target)),
    forcedLeft,
  );
  return {
    ...sides,
    ...layoutVerticalFan(rootId, up, "up", allNodes, allEdges, sides),
    ...layoutVerticalFan(rootId, down, "down", allNodes, allEdges, sides),
  };
}

/** A main idea's direct children that grow up and down (3-4), in map order. */
function verticalChildren(rootId: string, nodes: MindmapNode[], edges: MindmapEdge[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ids = getChildIds(edges, rootId);
  return {
    up: ids.filter((id) => byId.get(id)?.data.branch === "up"),
    down: ids.filter((id) => byId.get(id)?.data.branch === "down"),
  };
}

// One fan of vertical branches (3-4): the main idea with just these children, laid
// out top-to-bottom (mirrored for "up": each generation bottom-aligned facing its
// parent, so every line enters at the same height), sitting on the main idea. So the
// fan's lines stay short, it sits right above/below
// the main idea — moved further out only as far as it must to clear every side card
// it would otherwise overlap (a wide fan over tall side stacks goes past their ends).
function layoutVerticalFan(
  rootId: string,
  headIds: string[],
  side: "up" | "down",
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  sides: NodePositions,
): NodePositions {
  if (headIds.length === 0) return {};
  const ids = new Set([rootId, ...headIds.flatMap((id) => getSubtreeIds(edges, id))]);
  const fan = layoutOneTree(
    nodes.filter((n) => ids.has(n.id)),
    edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    "TB",
    side === "up",
  );
  const sizes = new Map(nodes.map((n) => [n.id, getNodeSize(n)]));
  const box = (id: string, p: { x: number; y: number }) => ({ ...p, ...(sizes.get(id) ?? { width: 0, height: 0 }) });
  // Every layout here keeps the main idea at (0, 0) — this fan and the side layout
  // alike — so the fan already sits on it.
  const cards = [...ids].filter((id) => id !== rootId).map((id) => box(id, fan[id]));

  const left = Math.min(...cards.map((c) => c.x));
  const right = Math.max(...cards.map((c) => c.x + c.width));
  const inTheWay = Object.entries(sides)
    .filter(([id]) => id !== rootId)
    .map(([id, p]) => box(id, p))
    .filter((c) => c.x < right && c.x + c.width > left);
  let clear = 0;
  if (inTheWay.length > 0 && side === "up") {
    const limit = Math.min(...inTheWay.map((c) => c.y)) - COUSIN_GAP;
    clear = Math.min(0, limit - Math.max(...cards.map((c) => c.y + c.height)));
  } else if (inTheWay.length > 0) {
    const limit = Math.max(...inTheWay.map((c) => c.y + c.height)) + COUSIN_GAP;
    clear = Math.max(0, limit - Math.min(...cards.map((c) => c.y)));
  }

  const out: NodePositions = {};
  for (const id of ids) if (id !== rootId) out[id] = { x: fan[id].x, y: fan[id].y + clear };
  return out;
}

// The side half of layoutOneTreeLR: see its comment above.
function layoutSidesLR(
  rootId: string,
  subNodes: MindmapNode[],
  subEdges: MindmapEdge[],
  forcedLeft?: Set<string>,
): NodePositions {
  const directChildIds = getChildIds(subEdges, rootId);
  const leftChildIds = directChildIds.filter((id) =>
    forcedLeft ? forcedLeft.has(id) : getNodeBranchSide(subNodes, subEdges, id) === "left",
  );
  if (leftChildIds.length === 0) return layoutOneTree(subNodes, subEdges, "LR");

  const rightChildIds = directChildIds.filter((id) => !leftChildIds.includes(id));
  const rightIds = new Set([rootId, ...rightChildIds.flatMap((id) => getSubtreeIds(subEdges, id))]);
  const leftIds = new Set([rootId, ...leftChildIds.flatMap((id) => getSubtreeIds(subEdges, id))]);

  const right = layoutOneTree(
    subNodes.filter((n) => rightIds.has(n.id)),
    subEdges.filter((e) => rightIds.has(e.source) && rightIds.has(e.target)),
    "LR",
  );
  const left = layoutOneTree(
    subNodes.filter((n) => leftIds.has(n.id)),
    subEdges.filter((e) => leftIds.has(e.source) && leftIds.has(e.target)),
    "LR",
    true,
  );

  const rootRightY = right[rootId].y;
  const rootLeftY = left[rootId].y;

  const positions: NodePositions = {};
  for (const [id, pos] of Object.entries(right)) positions[id] = { x: pos.x, y: pos.y - rootRightY };
  for (const [id, pos] of Object.entries(left)) {
    if (id === rootId) continue; // already placed from the right pass above
    positions[id] = { x: pos.x, y: pos.y - rootLeftY };
  }
  return positions;
}

function leafCount(edges: MindmapEdge[], id: string): number {
  const children = getChildIds(edges, id);
  return children.length === 0 ? 1 : children.reduce((sum, c) => sum + leafCount(edges, c), 0);
}

/**
 * "Balanced": the root's branches split between right and left so both sides carry
 * about the same number of end ideas — biggest branches first, each onto the lighter
 * side (right on a tie). Within a side, branches keep their on-screen order.
 */
export function balancedLeftIds(rootId: string, edges: MindmapEdge[], skip?: Set<string>): Set<string> {
  const children = getChildIds(edges, rootId)
    .filter((id) => !skip?.has(id))
    .map((id, index) => ({ id, index, leaves: leafCount(edges, id) }));
  children.sort((a, b) => b.leaves - a.leaves || a.index - b.index);
  const left = new Set<string>();
  let right = 0;
  let leftLeaves = 0;
  for (const c of children) {
    if (leftLeaves < right) {
      left.add(c.id);
      leftLeaves += c.leaves;
    } else right += c.leaves;
  }
  return left;
}

function subtree(nodes: MindmapNode[], edges: MindmapEdge[], rootId: string) {
  const ids = new Set(getSubtreeIds(edges, rootId));
  return {
    subNodes: nodes.filter((n) => ids.has(n.id)),
    subEdges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
  };
}

function translate(positions: NodePositions, dx: number, dy: number): NodePositions {
  const out: NodePositions = {};
  for (const [id, p] of Object.entries(positions)) out[id] = { x: p.x + dx, y: p.y + dy };
  return out;
}

// Reingold–Tilford tree layout (d3-hierarchy) for every tree on the map. Each tree is
// laid out around its own root, which stays where it is; trees then move apart only
// where they'd overlap (layout-forest.ts). Childless sticky notes, text, images and
// files stay put, and childless items linked to a tree keep their place beside it.
export function computeTreeLayout(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  direction: LayoutDirection = "LR",
  options: { balanced?: boolean } = {},
): NodePositions {
  const { trees, satellites } = classifyRoots(nodes, edges);
  if (trees.length === 0 && satellites.length === 0) return {};

  const laidOut = trees.map((root) => {
    const { subNodes, subEdges } = subtree(nodes, edges, root.id);
    // Balanced splits only the side branches; vertical ones (3-4) keep growing up/down.
    const { up, down } = verticalChildren(root.id, subNodes, subEdges);
    const relative =
      direction === "LR"
        ? layoutOneTreeLR(
            root.id,
            subNodes,
            subEdges,
            options.balanced ? balancedLeftIds(root.id, subEdges, new Set([...up, ...down])) : undefined,
          )
        : layoutOneTree(subNodes, subEdges, direction);
    const at = relative[root.id];
    return { rootId: root.id, positions: translate(relative, root.position.x - at.x, root.position.y - at.y) };
  });

  const axis = direction === "LR" ? "y" : "x";
  const sizeOf = boxSizeLookup(nodes);
  const positions = placeTrees(laidOut, axis, sizeOf);
  return { ...positions, ...placeSatellites(satellites, positions, nodes, axis, sizeOf, SIBLING_GAP) };
}

/**
 * "Tidy selected branch": lays out just this idea's branch in its tree's direction (a
 * left branch grows left), with the idea itself staying put, then slides the
 * neighbouring branches — at this level and every level up — just far enough that
 * nothing overlaps. Everything else stays where it is. A whole tree when it's a root;
 * radial trees are re-done whole (a part of a ring has no meaning on its own).
 */
export function computeSubtreeLayout(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  nodeId: string,
  radial: (nodes: MindmapNode[], edges: MindmapEdge[]) => NodePositions,
): NodePositions {
  const node = nodes.find((n) => n.id === nodeId);
  if (!node) return {};
  const mode = getTreeLayoutModes(nodes, edges).get(nodeId) ?? "LR";
  let rootId = nodeId;
  for (let p = getParentId(edges, rootId); p; p = getParentId(edges, rootId)) rootId = p;

  if (rootId === nodeId || mode === "radial") {
    // The whole tree, plus the childless items linked to it so they come along.
    const ids = new Set(getSubtreeIds(edges, rootId));
    for (const e of edges) {
      if (isHierarchyEdge(e)) continue;
      for (const [from, to] of [[e.source, e.target], [e.target, e.source]]) {
        if (ids.has(from) && getParentId(edges, to) === null && getChildIds(edges, to).length === 0) ids.add(to);
      }
    }
    const subNodes = nodes.filter((n) => ids.has(n.id));
    const subEdges = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    return mode === "radial" ? radial(subNodes, subEdges) : computeTreeLayout(subNodes, subEdges, mode);
  }

  const { subNodes, subEdges } = subtree(nodes, edges, nodeId);
  // A left branch grows left; inside a vertical branch going up (3-4), it grows up.
  const mirrored =
    mode === "LR"
      ? getNodeBranchSide(nodes, edges, nodeId) === "left"
      : getVerticalBranches(nodes, edges).get(nodeId) === "up";
  const relative = layoutOneTree(subNodes, subEdges, mode, mirrored);
  const at = relative[nodeId];
  const branch = translate(relative, node.position.x - at.x, node.position.y - at.y);
  return { ...branch, ...clearNeighbours(nodes, edges, nodeId, branch, mode === "LR" ? "y" : "x") };
}

// Walks up from the re-laid branch: at each level, siblings after it (along the
// breadth axis) move forward and siblings before it move back, each with its whole
// subtree, by exactly what they're short of clearing it. Returns only what moved.
function clearNeighbours(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  branchId: string,
  branch: NodePositions,
  axis: "x" | "y",
): NodePositions {
  const pos: NodePositions = Object.fromEntries(nodes.map((n) => [n.id, { ...n.position }]));
  Object.assign(pos, branch);
  const sizes = new Map(nodes.map((n) => [n.id, getNodeSize(n)]));
  const extent = (id: string) => (axis === "y" ? sizes.get(id)!.height : sizes.get(id)!.width);
  const range = (rootId: string) => {
    const ids = getSubtreeIds(edges, rootId);
    return {
      ids,
      min: Math.min(...ids.map((id) => pos[id][axis])),
      max: Math.max(...ids.map((id) => pos[id][axis] + extent(id))),
    };
  };
  const vertical = getVerticalBranches(nodes, edges);
  const moved = new Set<string>();
  const move = (ids: string[], by: number) => {
    for (const id of ids) {
      pos[id] = { ...pos[id], [axis]: pos[id][axis] + by };
      moved.add(id);
    }
  };

  let current = branchId;
  for (let parent = getParentId(edges, current); parent; parent = getParentId(edges, current)) {
    const parentAt = { position: pos[parent] };
    // Under a main idea only its own stack moves aside: that side, or (3-4) that row
    // of vertical branches.
    const stack = (id: string) => stackKey(vertical, { id, position: pos[id] }, parentAt, axis);
    const isRootLevel = getParentId(edges, parent) === null;
    const siblings = getChildIds(edges, parent).filter(
      (id) => id !== current && (!isRootLevel || stack(id) === stack(current)),
    );
    const at = pos[current][axis];
    const own = range(current);

    let edge = own.max;
    for (const id of siblings.filter((s) => pos[s][axis] > at).sort((a, b) => pos[a][axis] - pos[b][axis])) {
      const r = range(id);
      const by = Math.max(0, edge + COUSIN_GAP - r.min);
      if (by > 0) move(r.ids, by);
      edge = Math.max(edge, r.max + by);
    }
    edge = own.min;
    for (const id of siblings.filter((s) => pos[s][axis] <= at).sort((a, b) => pos[b][axis] - pos[a][axis])) {
      const r = range(id);
      const by = Math.max(0, r.max + COUSIN_GAP - edge);
      if (by > 0) move(r.ids, -by);
      edge = Math.min(edge, r.min - by);
    }
    current = parent;
  }

  const out: NodePositions = {};
  for (const id of moved) out[id] = pos[id];
  return out;
}
