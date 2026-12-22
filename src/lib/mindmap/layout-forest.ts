import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getChildIds, getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { getNodeSize } from "@/lib/mindmap/node-size";

// What Tidy does with the map as a whole, around the per-tree layouts: which primary
// ideas get laid out, keeping each tree where the user put it, pulling trees apart
// only when they'd overlap, and keeping linked side notes next to what they annotate.

export type NodePositions = Record<string, { x: number; y: number }>;
export type BreadthAxis = "x" | "y";

/** Clear space between two unrelated trees' boxes. */
export const FOREST_GAP = 80;

/** Sticky notes, bare text, images, files and frames (3-3): things people place freely. */
export function isFreeItem(node: MindmapNode): boolean {
  return Boolean(
    node.data.sticky || node.data.textOnly || node.data.imageOnly || node.data.fileOnly || node.data.frame,
  );
}

export interface RootGroups {
  /** Roots whose trees get laid out (ideas with or without children, free items with children). */
  trees: MindmapNode[];
  /** Childless primary items joined by a plain link to a tree: they follow that idea. */
  satellites: { node: MindmapNode; anchorId: string }[];
  /** Childless free items with no link into a tree: Tidy leaves them alone. */
  free: MindmapNode[];
}

export function classifyRoots(nodes: MindmapNode[], edges: MindmapEdge[]): RootGroups {
  const roots = getRootNodes(nodes, edges);
  const childless = new Set(roots.filter((r) => getChildIds(edges, r.id).length === 0).map((r) => r.id));
  // Anything not a childless root belongs to a real tree (a root with children, or a child).
  const inTree = (id: string) => nodes.some((n) => n.id === id) && !childless.has(id);

  const groups: RootGroups = { trees: [], satellites: [], free: [] };
  for (const root of roots) {
    if (!childless.has(root.id)) {
      groups.trees.push(root);
      continue;
    }
    const link = edges.find(
      (e) =>
        !isHierarchyEdge(e) &&
        ((e.source === root.id && inTree(e.target)) || (e.target === root.id && inTree(e.source))),
    );
    if (link) groups.satellites.push({ node: root, anchorId: link.source === root.id ? link.target : link.source });
    else if (isFreeItem(root)) groups.free.push(root);
    else groups.trees.push(root);
  }
  return groups;
}

/** The roots Tidy lays out (exported for tests and the layout menu). */
export function getLayoutRoots(nodes: MindmapNode[], edges: MindmapEdge[]): MindmapNode[] {
  return classifyRoots(nodes, edges).trees;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function boundsOf(positions: NodePositions, sizeOf: (id: string) => { width: number; height: number }): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [id, p] of Object.entries(positions)) {
    const { width, height } = sizeOf(id);
    box.left = Math.min(box.left, p.x);
    box.top = Math.min(box.top, p.y);
    box.right = Math.max(box.right, p.x + width);
    box.bottom = Math.max(box.bottom, p.y + height);
  }
  return box;
}

function overlaps(a: Box, b: Box, gap: number): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

function shifted(box: Box, axis: BreadthAxis, by: number): Box {
  return axis === "y"
    ? { ...box, top: box.top + by, bottom: box.bottom + by }
    : { ...box, left: box.left + by, right: box.right + by };
}

export interface LaidOutTree {
  rootId: string;
  positions: NodePositions;
}

/**
 * Keeps every tree where its root is now, then — in reading order along the breadth
 * axis — moves a tree further along that axis only if its box would overlap a tree
 * already placed (with FOREST_GAP between). Trees that don't collide never move, so
 * tidying again changes nothing.
 */
export function placeTrees(
  trees: LaidOutTree[],
  axis: BreadthAxis,
  sizeOf: (id: string) => { width: number; height: number },
): NodePositions {
  const withBoxes = trees.map((t) => ({ ...t, box: boundsOf(t.positions, sizeOf) }));
  const start = (b: Box) => (axis === "y" ? b.top : b.left);
  const end = (b: Box) => (axis === "y" ? b.bottom : b.right);
  withBoxes.sort((a, b) => start(a.box) - start(b.box));

  const placed: Box[] = [];
  const out: NodePositions = {};
  for (const tree of withBoxes) {
    let by = 0;
    // Each step clears one placed box and moves strictly forward, so this ends.
    for (let guard = 0; guard <= placed.length; guard++) {
      const hit = placed.find((p) => overlaps(shifted(tree.box, axis, by), p, FOREST_GAP));
      if (!hit) break;
      by = end(hit) + FOREST_GAP - start(tree.box);
    }
    placed.push(shifted(tree.box, axis, by));
    for (const [id, p] of Object.entries(tree.positions)) {
      out[id] = axis === "y" ? { x: p.x, y: p.y + by } : { x: p.x + by, y: p.y };
    }
  }
  return out;
}

/**
 * A linked side note keeps the same offset from the idea it's linked to as before
 * Tidy, so it travels with that idea. If it would then cover a laid-out idea, it
 * slides along the breadth axis (the way it already leaned) until clear.
 * `centreOf` (radial): an offset pointing back towards the cluster's centre is
 * flipped to point outward, so the note never lands among the branches.
 */
export function placeSatellites(
  satellites: RootGroups["satellites"],
  laidOut: NodePositions,
  nodes: MindmapNode[],
  axis: BreadthAxis,
  sizeOf: (id: string) => { width: number; height: number },
  gap: number,
  centreOf?: (anchorId: string) => { x: number; y: number } | undefined,
): NodePositions {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const obstacles = Object.entries(laidOut).map(([id, p]) => {
    const { width, height } = sizeOf(id);
    return { left: p.x, top: p.y, right: p.x + width, bottom: p.y + height };
  });

  const out: NodePositions = {};
  for (const { node, anchorId } of satellites) {
    const anchor = byId.get(anchorId);
    const anchorNow = laidOut[anchorId];
    if (!anchor || !anchorNow) continue;
    const offset = { x: node.position.x - anchor.position.x, y: node.position.y - anchor.position.y };
    const centre = centreOf?.(anchorId);
    if (centre && offset.x * (anchorNow.x - centre.x) + offset.y * (anchorNow.y - centre.y) < 0) {
      offset.x = -offset.x;
      offset.y = -offset.y;
    }
    const pos = { x: anchorNow.x + offset.x, y: anchorNow.y + offset.y };
    const { width, height } = sizeOf(node.id);
    const direction = offset[axis] < 0 ? -1 : 1;

    for (let guard = 0; guard <= obstacles.length; guard++) {
      const box = { left: pos.x, top: pos.y, right: pos.x + width, bottom: pos.y + height };
      const hit = obstacles.find((o) => overlaps(box, o, gap));
      if (!hit) break;
      const span = axis === "y" ? height : width;
      pos[axis] =
        direction > 0
          ? (axis === "y" ? hit.bottom : hit.right) + gap
          : (axis === "y" ? hit.top : hit.left) - gap - span;
    }
    out[node.id] = pos;
    obstacles.push({ left: pos.x, top: pos.y, right: pos.x + width, bottom: pos.y + height });
  }
  return out;
}

export function sizeLookup(nodes: MindmapNode[]): (id: string) => { width: number; height: number } {
  const sizes = new Map(nodes.map((n) => [n.id, getNodeSize(n)]));
  return (id) => sizes.get(id) ?? { width: 0, height: 0 };
}
