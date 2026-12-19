import { tree as d3Tree, stratify } from "d3-hierarchy";

import type { MindmapNode, MindmapEdge } from "@/types/mindmap";
import { getParentId, getChildIds, getRootNodes, getSubtreeIds } from "@/lib/mindmap/tree-utils";
import { getNodeBranchSide } from "@/lib/mindmap/branch-side";
import { getNodeSize } from "@/lib/mindmap/node-size";

export type LayoutDirection = "LR" | "TB";
export type NodePositions = Record<string, { x: number; y: number }>;

// Pitches for default-size cards (unchanged from before sizes were considered, so a
// map of ordinary cards tidies exactly as it always did) ...
const DEPTH_SPACING = 260; // distance between generations
const SIBLING_SPACING = 90; // distance between siblings at the same depth
// ... and the clear space kept when real sizes need more than that: a wide root or a
// long label must not overlap its children (branch lines would hook backwards into
// them), and in a top-to-bottom tree 180px-wide siblings must not sit 90px apart.
const MIN_DEPTH_GAP = 80;
const MIN_BREADTH_GAP = 24;
const FOREST_GAP = 80; // clear space between unrelated primary ideas' trees, along the breadth axis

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
  // (centre to centre) — the default-card pitch, or more when the two cards' own
  // half-extents plus a gap need it. Cousins keep d3's customary double spacing.
  const layout = d3Tree<FlatNode>()
    .nodeSize([1, 1])
    .separation((a, b) =>
      Math.max(
        SIBLING_SPACING * (a.parent === b.parent ? 1 : 2),
        (sizeOf(a.data.id).breadth + sizeOf(b.data.id).breadth) / 2 + MIN_BREADTH_GAP,
      ),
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
function layoutOneTreeLR(rootId: string, subNodes: MindmapNode[], subEdges: MindmapEdge[]): NodePositions {
  const directChildIds = getChildIds(subEdges, rootId);
  const leftChildIds = directChildIds.filter(
    (id) => getNodeBranchSide(subNodes, subEdges, id) === "left",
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

// Reingold–Tilford tree layout (d3-hierarchy). Mindmaps are a forest of strict trees
// (multiple independent primary ideas are allowed), so each root's subtree is laid out
// independently with the same single-tree primitive, then the trees are stacked along
// the breadth axis with a gap so unrelated primary ideas never overlap.
export function computeTreeLayout(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  direction: LayoutDirection = "LR",
): NodePositions {
  const roots = getRootNodes(nodes, edges);
  if (roots.length === 0) return {};

  const positions: NodePositions = {};
  let cursor = 0;

  for (const root of roots) {
    const ids = new Set(getSubtreeIds(edges, root.id));
    const subNodes = nodes.filter((n) => ids.has(n.id));
    const subEdges = edges.filter((e) => ids.has(e.source) && ids.has(e.target));

    const subPositions =
      direction === "LR"
        ? layoutOneTreeLR(root.id, subNodes, subEdges)
        : layoutOneTree(subNodes, subEdges, direction);

    // This tree's breadth span, edge to edge (top-left corners plus each card's extent).
    const sizeOf = sizeLookup(subNodes, direction);
    let breadthMin = Infinity;
    let breadthMax = -Infinity;
    for (const [id, pos] of Object.entries(subPositions)) {
      const start = direction === "LR" ? pos.y : pos.x;
      breadthMin = Math.min(breadthMin, start);
      breadthMax = Math.max(breadthMax, start + sizeOf(id).breadth);
    }

    // The breadth axis is `y` for LR (siblings spread vertically) and `x` for TB
    // (siblings spread horizontally) — offset only that axis so every tree's root
    // still starts at depth 0 on the other axis.
    for (const [id, pos] of Object.entries(subPositions)) {
      positions[id] =
        direction === "LR"
          ? { x: pos.x, y: pos.y - breadthMin + cursor }
          : { x: pos.x - breadthMin + cursor, y: pos.y };
    }

    cursor += breadthMax - breadthMin + FOREST_GAP;
  }

  return positions;
}
