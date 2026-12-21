import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";

// Expand all / Collapse all (2b-9, in the Tidy menu). "All" is what you're looking
// at: the whole map, or — in focus mode — the focused branch.

function scope(nodes: MindmapNode[], edges: MindmapEdge[], focusedId: string | null): MindmapNode[] {
  const focused = getFocusedSubtree(edges, focusedId);
  return focused ? nodes.filter((n) => focused.has(n.id)) : nodes;
}

/**
 * The ideas Collapse all closes: every idea with ideas under it — except the tops
 * (main ideas; in focus mode, the focused idea), which stay open so their first
 * level still shows. Ideas inside branches that are already closed count too, so
 * opening one later shows one level at a time.
 */
export function collapseAllIds(nodes: MindmapNode[], edges: MindmapEdge[], focusedId: string | null): string[] {
  const tree = edges.filter(isHierarchyEdge);
  const parents = new Set(tree.map((e) => e.source));
  const children = new Set(tree.map((e) => e.target));
  return scope(nodes, edges, focusedId)
    .filter((n) => parents.has(n.id) && !n.data.collapsed)
    .filter((n) => (focusedId ? n.id !== focusedId : children.has(n.id)))
    .map((n) => n.id);
}

/** The ideas Expand all opens: every closed one. */
export function expandAllIds(nodes: MindmapNode[], edges: MindmapEdge[], focusedId: string | null): string[] {
  return scope(nodes, edges, focusedId)
    .filter((n) => n.data.collapsed)
    .map((n) => n.id);
}
