import { Position } from "@xyflow/react";

import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { getNodeSize } from "@/lib/mindmap/node-size";
import {
  getBranchEdgeParams,
  getFloatingEdgeParams,
  type FloatingEdgeParams,
  type Rect,
} from "@/lib/mindmap/floating-edge";

export type TreeLayoutMode = "LR" | "TB" | "radial";

export function nodeRect(node: MindmapNode): Rect {
  return { x: node.position.x, y: node.position.y, ...getNodeSize(node) };
}

/**
 * How an unstamped (pre-existing) tree reads: top-to-bottom when every child sits
 * entirely below (or entirely above) the root AND the children straddle the root's
 * centre column — the shape Tidy "top to bottom" produces. Anything else reads as
 * left/right. The straddle check matters: a side branch whose children all happen to
 * sit lower-right (say its first child was deleted) is still a left-right branch, and
 * docking it vertically would draw S-curves out of the root's bottom.
 */
export function inferMode(root: Rect, children: Rect[]): "LR" | "TB" {
  if (children.length === 0) return "LR";
  const allBelow = children.every((c) => c.y >= root.y + root.height);
  const allAbove = children.every((c) => c.y + c.height <= root.y);
  if (!allBelow && !allAbove) return "LR";
  const rootCentreX = root.x + root.width / 2;
  const minLeft = Math.min(...children.map((c) => c.x));
  const maxRight = Math.max(...children.map((c) => c.x + c.width));
  return minLeft <= rootCentreX && rootCentreX <= maxRight ? "TB" : "LR";
}

const cache = new WeakMap<MindmapNode[], WeakMap<MindmapEdge[], Map<string, TreeLayoutMode>>>();

/**
 * Every node's tree layout mode (its root's `data.layout`, stamped by Tidy, else
 * inferred). Memoised on the store's (immutable) nodes/edges arrays, so the many edge
 * components reading it during one render share a single O(n + E) pass.
 */
export function getTreeLayoutModes(nodes: MindmapNode[], edges: MindmapEdge[]): Map<string, TreeLayoutMode> {
  let byEdges = cache.get(nodes);
  if (!byEdges) {
    byEdges = new WeakMap();
    cache.set(nodes, byEdges);
  }
  const hit = byEdges.get(edges);
  if (hit) return hit;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenOf = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const edge of edges) {
    if (!isHierarchyEdge(edge)) continue;
    hasParent.add(edge.target);
    const list = childrenOf.get(edge.source);
    if (list) list.push(edge.target);
    else childrenOf.set(edge.source, [edge.target]);
  }

  const modes = new Map<string, TreeLayoutMode>();
  for (const node of nodes) {
    if (hasParent.has(node.id)) continue;
    const childIds = childrenOf.get(node.id) ?? [];
    const mode: TreeLayoutMode =
      node.data.layout ??
      inferMode(
        nodeRect(node),
        childIds.flatMap((id) => {
          const child = byId.get(id);
          return child ? [nodeRect(child)] : [];
        }),
      );
    // Walk the tree (cycle-safe) giving every node its root's mode.
    const stack = [node.id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (modes.has(id)) continue;
      modes.set(id, mode);
      stack.push(...(childrenOf.get(id) ?? []));
    }
  }

  byEdges.set(edges, modes);
  return modes;
}

/** Endpoints for a parent→child edge in a tree laid out in `mode`. */
export function resolveHierarchyEdgeParams(source: Rect, target: Rect, mode: TreeLayoutMode): FloatingEdgeParams {
  if (mode === "LR") return getBranchEdgeParams(source, target, "horizontal");
  if (mode === "TB") return getBranchEdgeParams(source, target, "vertical");
  return getFloatingEdgeParams(source, target);
}

const fanCache = new WeakMap<MindmapNode[], WeakMap<MindmapEdge[], Map<string, Set<Position>>>>();

/**
 * For every node with children, the sides its child branches currently leave from —
 * one "knot" per side (a two-sided root has Left and Right). Memoised like
 * getTreeLayoutModes, so each node's chrome reads it in O(1).
 */
export function getFanSideMap(nodes: MindmapNode[], edges: MindmapEdge[]): Map<string, Set<Position>> {
  let byEdges = fanCache.get(nodes);
  if (!byEdges) {
    byEdges = new WeakMap();
    fanCache.set(nodes, byEdges);
  }
  const hit = byEdges.get(edges);
  if (hit) return hit;

  const modes = getTreeLayoutModes(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sides = new Map<string, Set<Position>>();
  for (const edge of edges) {
    if (!isHierarchyEdge(edge)) continue;
    const parent = byId.get(edge.source);
    const child = byId.get(edge.target);
    if (!parent || !child) continue;
    const side = resolveHierarchyEdgeParams(nodeRect(parent), nodeRect(child), modes.get(parent.id) ?? "LR")
      .sourcePosition;
    const set = sides.get(parent.id);
    if (set) set.add(side);
    else sides.set(parent.id, new Set([side]));
  }

  byEdges.set(edges, sides);
  return sides;
}

// Every side of each idea a branch line touches: where its branches leave (as above)
// and where its parent's branch arrives. A link's arrowhead stays off these sides
// (see dockAvoiding in floating-edge.ts).
const branchSideCache = new WeakMap<MindmapNode[], WeakMap<MindmapEdge[], Map<string, Set<Position>>>>();

export function getBranchSideMap(nodes: MindmapNode[], edges: MindmapEdge[]): Map<string, Set<Position>> {
  let byEdges = branchSideCache.get(nodes);
  if (!byEdges) {
    byEdges = new WeakMap();
    branchSideCache.set(nodes, byEdges);
  }
  const hit = byEdges.get(edges);
  if (hit) return hit;

  const modes = getTreeLayoutModes(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sides = new Map<string, Set<Position>>();
  const add = (id: string, side: Position) => {
    const set = sides.get(id);
    if (set) set.add(side);
    else sides.set(id, new Set([side]));
  };
  for (const edge of edges) {
    if (!isHierarchyEdge(edge)) continue;
    const parent = byId.get(edge.source);
    const child = byId.get(edge.target);
    if (!parent || !child) continue;
    const params = resolveHierarchyEdgeParams(nodeRect(parent), nodeRect(child), modes.get(parent.id) ?? "LR");
    add(parent.id, params.sourcePosition);
    add(child.id, params.targetPosition);
  }

  byEdges.set(edges, sides);
  return sides;
}

export function getFanSides(nodes: MindmapNode[], edges: MindmapEdge[], nodeId: string): Set<Position> {
  return new Set(getFanSideMap(nodes, edges).get(nodeId));
}

// Where a node's one collapse chevron sits when its branches fan out of several sides
// (a two-sided root): the conventional reading direction wins.
const KNOT_PREFERENCE = [Position.Right, Position.Bottom, Position.Left, Position.Top];

/** The single knot side a node's collapse chevron sits on, or null without children. */
export function getPrimaryFanSide(nodes: MindmapNode[], edges: MindmapEdge[], nodeId: string): Position | null {
  const sides = getFanSideMap(nodes, edges).get(nodeId);
  if (!sides) return null;
  return KNOT_PREFERENCE.find((side) => sides.has(side)) ?? null;
}
