import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getHiddenIds, getParentId, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { stableStringify } from "@/lib/mindmap/canonical-content";

// Helpers for Undo/Redo: show the user what just changed instead of clearing the
// selection and leaving them to hunt for it.

/**
 * Collapsing a branch isn't an undoable edit (see toggleCollapsed), so restoring an
 * older snapshot must not re-open or re-close branches the user has set since.
 */
export function keepCurrentCollapse(restored: MindmapNode[], current: MindmapNode[]): MindmapNode[] {
  const now = new Map(current.map((n) => [n.id, n]));
  return restored.map((n) => {
    const cur = now.get(n.id);
    if (!cur || Boolean(cur.data.collapsed) === Boolean(n.data.collapsed)) return n;
    const data = { ...n.data };
    if (cur.data.collapsed === undefined) delete data.collapsed;
    else data.collapsed = cur.data.collapsed;
    return { ...n, data };
  });
}

function nodeKey(n: MindmapNode): string {
  const data = { ...n.data };
  delete data.collapsed;
  return stableStringify({ type: n.type, position: n.position, width: n.width, height: n.height, zIndex: n.zIndex, data });
}

function edgeKey(e: MindmapEdge): string {
  return stableStringify({ source: e.source, target: e.target, type: e.type, data: e.data });
}

/**
 * Ideas on `after` that an Undo/Redo from `before` added, edited or moved — plus the
 * ideas a changed connection points at (the child for a parent link, both ends for a
 * plain link). Ideas inside a collapsed branch are shown by that branch's visible top.
 */
export function changedNodeIds(
  before: { nodes: MindmapNode[]; edges: MindmapEdge[] },
  after: { nodes: MindmapNode[]; edges: MindmapEdge[] },
): string[] {
  const exists = new Set(after.nodes.map((n) => n.id));
  const changed = new Set<string>();

  const old = new Map(before.nodes.map((n) => [n.id, nodeKey(n)]));
  for (const n of after.nodes) if (old.get(n.id) !== nodeKey(n)) changed.add(n.id);

  const beforeEdges = new Map(before.edges.map((e) => [e.id, edgeKey(e)]));
  const afterEdges = new Map(after.edges.map((e) => [e.id, edgeKey(e)]));
  const touched = [
    ...after.edges.filter((e) => beforeEdges.get(e.id) !== afterEdges.get(e.id)),
    ...before.edges.filter((e) => !afterEdges.has(e.id)),
  ];
  for (const e of touched) {
    const ends = isHierarchyEdge(e) ? [e.target] : [e.source, e.target];
    for (const id of ends) if (exists.has(id)) changed.add(id);
  }

  const hidden = getHiddenIds(after.nodes, after.edges);
  const shown = new Set<string>();
  for (const id of changed) {
    let at: string | null = id;
    while (at && hidden.has(at)) at = getParentId(after.edges, at);
    if (at) shown.add(at);
  }
  // Map order, so the primary selection (the last one) is stable.
  return after.nodes.filter((n) => shown.has(n.id)).map((n) => n.id);
}
