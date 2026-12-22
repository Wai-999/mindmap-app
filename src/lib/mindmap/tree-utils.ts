import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// The hierarchy (parent→child) is a strict forest: every node has at most one
// incoming hierarchy edge. A mindmap can *also* hold free-form "link" edges — cosmetic
// relationship lines a user drew between any two nodes — which must never be mistaken
// for structure, so every helper below filters them out before deriving parent/child.
export function isHierarchyEdge(edge: MindmapEdge): boolean {
  return edge.data?.kind !== "link";
}

export function getParentId(edges: MindmapEdge[], nodeId: string): string | null {
  const edge = edges.find((e) => isHierarchyEdge(e) && e.target === nodeId);
  return edge ? edge.source : null;
}

export function getChildIds(edges: MindmapEdge[], nodeId: string): string[] {
  return edges.filter((e) => isHierarchyEdge(e) && e.source === nodeId).map((e) => e.target);
}

// Every idea's children, in line order — built once per call so a walk down a branch
// doesn't scan every line again for each idea it visits (2b-19). Deliberately not
// cached: these helpers are also handed arrays that are still being built.
function childLists(edges: MindmapEdge[]): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const e of edges) {
    if (!isHierarchyEdge(e)) continue;
    const list = children.get(e.source);
    if (list) list.push(e.target);
    else children.set(e.source, [e.target]);
  }
  return children;
}

function walkDown(children: Map<string, string[]>, nodeId: string, visit: (id: string) => void): void {
  const seen = new Set<string>([nodeId]);
  const stack = [...(children.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    visit(id);
    const next = children.get(id);
    if (next) for (const c of next) stack.push(c);
  }
}

// The hierarchy is meant to be a forest, but content arrives from imports, old saves
// and collaborators — a single bad edge forming a cycle (A→B→A) must not hang the tab.
// Both walks below track what they've seen and stop at a repeat.
export function getDescendantIds(edges: MindmapEdge[], nodeId: string): string[] {
  const result: string[] = [];
  walkDown(childLists(edges), nodeId, (id) => result.push(id));
  return result;
}

// The subtree rooted at nodeId, including nodeId itself.
export function getSubtreeIds(edges: MindmapEdge[], nodeId: string): string[] {
  return [nodeId, ...getDescendantIds(edges, nodeId)];
}

// Ids that some branch line points to, i.e. ideas with a parent.
function childIdSet(edges: MindmapEdge[]): Set<string> {
  const targets = new Set<string>();
  for (const e of edges) if (isHierarchyEdge(e)) targets.add(e.target);
  return targets;
}

export function getRootNode(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
): MindmapNode | null {
  const hasParent = childIdSet(edges);
  return nodes.find((n) => !hasParent.has(n.id)) ?? null;
}

// A mindmap can hold several independent primary ideas — a forest of trees, not a
// single tree. This returns all of them (parentless nodes), in `nodes` array order. A
// node linked to (but not hierarchically parented by) another node is still a root.
// A frame (3-3) is a region, not an idea: never a root — so the outline, Tidy, the
// colour of a new idea, exports and keyboard navigation all pass it by. An idea that
// an older build hung off a frame (it drew it as a card) counts as a root instead, so
// it can't drop out of the outline and exports.
export function getRootNodes(nodes: MindmapNode[], edges: MindmapEdge[]): MindmapNode[] {
  const frames = new Set(nodes.filter((n) => n.data.frame === true).map((n) => n.id));
  const hasParent = new Set<string>();
  for (const e of edges) if (isHierarchyEdge(e) && !frames.has(e.source)) hasParent.add(e.target);
  return nodes.filter((n) => !frames.has(n.id) && !hasParent.has(n.id));
}

export function isRootNode(edges: MindmapEdge[], nodeId: string): boolean {
  return !edges.some((e) => isHierarchyEdge(e) && e.target === nodeId);
}

export function getDepth(edges: MindmapEdge[], nodeId: string): number {
  let depth = 0;
  let currentId: string | null = nodeId;
  const seen = new Set<string>([nodeId]);

  while (currentId) {
    const parentId: string | null = getParentId(edges, currentId);
    if (!parentId || seen.has(parentId)) break;
    seen.add(parentId);
    depth += 1;
    currentId = parentId;
  }

  return depth;
}

// Nodes whose id is not in `hiddenIds` (used to cull collapsed subtrees before handing
// arrays to <ReactFlow>) plus the edges that connect only surviving nodes.
export function filterVisible(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  hiddenIds: ReadonlySet<string>,
): { nodes: MindmapNode[]; edges: MindmapEdge[] } {
  if (hiddenIds.size === 0) return { nodes, edges };

  const visibleNodes = nodes.filter((n) => !hiddenIds.has(n.id));
  const visibleEdges = edges.filter(
    (e) => !hiddenIds.has(e.source) && !hiddenIds.has(e.target),
  );
  return { nodes: visibleNodes, edges: visibleEdges };
}

// All descendant ids of collapsed nodes — i.e. everything filterVisible should hide.
export function getHiddenIds(nodes: MindmapNode[], edges: MindmapEdge[]): Set<string> {
  return getHiddenIdsUnder(collapsedIds(nodes), edges);
}

/** The ideas that are folded, in map order (a frame (3-3) never folds anything away). */
export function collapsedIds(nodes: MindmapNode[]): string[] {
  const ids: string[] = [];
  for (const n of nodes) if (n.data.collapsed && !n.data.frame) ids.push(n.id);
  return ids;
}

// getHiddenIds from just the folded ideas' ids, so the canvas can keep the result while
// only positions change (a drag) — see mindmap-canvas.tsx.
export function getHiddenIdsUnder(collapsed: readonly string[], edges: MindmapEdge[]): Set<string> {
  const hidden = new Set<string>();
  if (collapsed.length === 0) return hidden;
  const children = childLists(edges);
  for (const id of collapsed) walkDown(children, id, (d) => hidden.add(d));
  return hidden;
}

export interface LinkedNode {
  edgeId: string;
  /** The idea at the link's other end. */
  nodeId: string;
  label?: string;
  /** Arrowheads, seen from the idea asked about. */
  pointsToOther: boolean;
  pointsToThis: boolean;
}

// The ideas a node is joined to by link lines (2b-3) — never its parent or children.
// In the order the links were drawn; a link to itself (not possible through the UI,
// but stored data can hold anything) is left out.
export function getLinkedNodes(edges: MindmapEdge[], nodeId: string): LinkedNode[] {
  const result: LinkedNode[] = [];
  for (const e of edges) {
    if (isHierarchyEdge(e) || e.source === e.target) continue;
    const outgoing = e.source === nodeId;
    if (!outgoing && e.target !== nodeId) continue;
    const toTarget = e.data?.endMarker === "arrow";
    const toSource = e.data?.startMarker === "arrow";
    result.push({
      edgeId: e.id,
      nodeId: outgoing ? e.target : e.source,
      ...(e.data?.label ? { label: e.data.label } : {}),
      pointsToOther: outgoing ? toTarget : toSource,
      pointsToThis: outgoing ? toSource : toTarget,
    });
  }
  return result;
}
