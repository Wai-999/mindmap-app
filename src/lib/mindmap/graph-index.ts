import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";

// Constant-time lookups over the editor's current ideas, lines and files (2b-19).
// Every idea on the canvas reads its own details on every change to the map; with a
// linear search each, a 2000-idea map did millions of comparisons per keystroke or drag
// frame. Each index is built once per array and kept in a WeakMap keyed on that array:
// the store replaces an array whenever anything in it changes and never edits one in
// place (the caches in edge-docking.ts, tasks.ts and focus.ts rely on the same), so a
// kept index can't go stale, and it's dropped with the array.
//
// Only for the store's arrays. An array that is still being pushed to (import and
// paste build theirs that way) must not be indexed — use tree-utils' helpers there.

const nodeCache = new WeakMap<readonly MindmapNode[], ReadonlyMap<string, MindmapNode>>();

/** Ideas by id. A repeated id (stored data can hold anything) keeps the first, like `nodes.find`. */
export function nodeById(nodes: readonly MindmapNode[]): ReadonlyMap<string, MindmapNode> {
  let map = nodeCache.get(nodes);
  if (!map) {
    const built = new Map<string, MindmapNode>();
    for (const n of nodes) if (!built.has(n.id)) built.set(n.id, n);
    map = built;
    nodeCache.set(nodes, map);
  }
  return map;
}

export interface HierarchyIndex {
  /** The parent: the first branch line into an idea, like getParentId. */
  parentOf: ReadonlyMap<string, string>;
  /** The children, in line order, like getChildIds. Link lines are never branches. */
  childrenOf: ReadonlyMap<string, readonly string[]>;
}

const hierarchyCache = new WeakMap<readonly MindmapEdge[], HierarchyIndex>();

export function hierarchyIndex(edges: readonly MindmapEdge[]): HierarchyIndex {
  let index = hierarchyCache.get(edges);
  if (!index) {
    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    for (const e of edges) {
      if (!isHierarchyEdge(e)) continue;
      if (!parentOf.has(e.target)) parentOf.set(e.target, e.source);
      const list = childrenOf.get(e.source);
      if (list) list.push(e.target);
      else childrenOf.set(e.source, [e.target]);
    }
    index = { parentOf, childrenOf };
    hierarchyCache.set(edges, index);
  }
  return index;
}

/**
 * How many ideas sit below this one — getDescendantIds(edges, id).length, without
 * scanning every line per idea. A broken map with a loop still finishes.
 */
export function descendantCount(index: HierarchyIndex, nodeId: string): number {
  const seen = new Set<string>([nodeId]);
  const stack = [...(index.childrenOf.get(nodeId) ?? [])];
  let count = 0;
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    count++;
    const children = index.childrenOf.get(id);
    if (children) for (const c of children) stack.push(c);
  }
  return count;
}

export interface AttachmentIndex {
  /** Each idea's first file of any kind. */
  first: ReadonlyMap<string, AttachmentRecord>;
  /** Each idea's first picture. */
  firstImage: ReadonlyMap<string, AttachmentRecord>;
}

const attachmentCache = new WeakMap<readonly AttachmentRecord[], AttachmentIndex>();

export function attachmentsByNode(attachments: readonly AttachmentRecord[]): AttachmentIndex {
  let index = attachmentCache.get(attachments);
  if (!index) {
    const first = new Map<string, AttachmentRecord>();
    const firstImage = new Map<string, AttachmentRecord>();
    for (const a of attachments) {
      if (!first.has(a.nodeId)) first.set(a.nodeId, a);
      if (a.mimeType.startsWith("image/") && !firstImage.has(a.nodeId)) firstImage.set(a.nodeId, a);
    }
    index = { first, firstImage };
    attachmentCache.set(attachments, index);
  }
  return index;
}
