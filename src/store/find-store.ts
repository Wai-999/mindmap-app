import { create } from "zustand";

import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { containsQuery, normalizeQuery } from "@/lib/mindmap/text-match";
import { useEditorStore } from "@/store/editor-store";

// Find on the canvas (2b-5). Kept apart from the editor store: nothing here is part
// of the map, so none of it is saved, undone or shared with collaborators.
//
// Ideas match on their text or their note, including ideas tucked inside closed
// branches (going to one opens its branch). Matches run in outline order — each main
// idea, then its branch from the top — the same order as the Outline view and exports.

interface FindState {
  /** A find bar is on screen to open (canvas views only). */
  available: number;
  open: boolean;
  query: string;
  /** The match last gone to; null until Enter/next is used for this query. */
  currentId: string | null;
  /** Bumped to ask the find bar to put the cursor back in its box. */
  focusSeq: number;
  mount: () => () => void;
  openFind: () => boolean;
  closeFind: () => void;
  setQuery: (query: string) => void;
  /** Goes to the next (1) or previous (-1) match: opens its branch, selects it, shows it. */
  step: (dir: 1 | -1) => void;
}

const initial = { open: false, query: "", currentId: null, focusSeq: 0 };

export const useFindStore = create<FindState>()((set, get) => ({
  available: 0,
  ...initial,
  mount: () => {
    set((s) => ({ available: s.available + 1 }));
    return () => set((s) => ({ available: s.available - 1, ...(s.available <= 1 ? initial : {}) }));
  },
  openFind: () => {
    if (get().available <= 0) return false;
    set((s) => ({ open: true, focusSeq: s.focusSeq + 1 }));
    return true;
  },
  closeFind: () => set({ open: false, currentId: null }),
  setQuery: (query) => set({ query, currentId: null }),
  step: (dir) => {
    const { query, currentId } = get();
    const { nodes, edges, revealNode } = useEditorStore.getState();
    const ids = findMatches(nodes, edges, query);
    if (ids.length === 0) return;
    const at = currentId ? ids.indexOf(currentId) : -1;
    const next = at === -1 ? (dir === 1 ? 0 : ids.length - 1) : (at + dir + ids.length) % ids.length;
    set({ currentId: ids[next] });
    revealNode(ids[next]);
  },
}));

/** The query Find is showing results for right now ("" when closed or empty). */
export function activeFindQuery(s: Pick<FindState, "open" | "query">): string {
  return s.open ? s.query : "";
}

let lastOrder: { nodes: MindmapNode[]; edges: MindmapEdge[]; ids: string[] } | null = null;

function outlineOrder(nodes: MindmapNode[], edges: MindmapEdge[]): string[] {
  if (lastOrder && lastOrder.nodes === nodes && lastOrder.edges === edges) return lastOrder.ids;
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of edges) {
    if (!isHierarchyEdge(e)) continue;
    hasParent.add(e.target);
    const list = children.get(e.source);
    if (list) list.push(e.target);
    else children.set(e.source, [e.target]);
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    // A bad save can hold a loop; each idea is listed once.
    if (seen.has(id)) return;
    seen.add(id);
    ids.push(id);
    for (const child of children.get(id) ?? []) walk(child);
  };
  for (const n of nodes) if (!hasParent.has(n.id)) walk(n.id);
  for (const n of nodes) walk(n.id); // anything only reachable through a loop
  const known = new Set(nodes.map((n) => n.id));
  const result = ids.filter((id) => known.has(id));
  lastOrder = { nodes, edges, ids: result };
  return result;
}

function matches(node: MindmapNode, q: string): boolean {
  return containsQuery(node.data.label, q) || (!!node.data.note && containsQuery(node.data.note, q));
}

let lastSet: { nodes: MindmapNode[]; query: string; ids: ReadonlySet<string> | null } | null = null;

/**
 * The ideas that match, for fading the rest — null when there's nothing to fade
 * (no query, or nothing matches: then the canvas stays as it is and the bar says so).
 * Cached per (nodes, query) because every node and line asks for it on each render.
 */
export function findMatchSet(nodes: MindmapNode[], query: string): ReadonlySet<string> | null {
  if (lastSet && lastSet.nodes === nodes && lastSet.query === query) return lastSet.ids;
  const q = normalizeQuery(query);
  let ids: ReadonlySet<string> | null = null;
  if (q) {
    const set = new Set(nodes.filter((n) => matches(n, q)).map((n) => n.id));
    ids = set.size > 0 ? set : null;
  }
  lastSet = { nodes, query, ids };
  return ids;
}

/** Matching ideas in outline order. */
export function findMatches(nodes: MindmapNode[], edges: MindmapEdge[], query: string): string[] {
  const set = findMatchSet(nodes, query);
  return set ? outlineOrder(nodes, edges).filter((id) => set.has(id)) : [];
}
