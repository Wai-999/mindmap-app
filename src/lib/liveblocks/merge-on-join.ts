import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// When this tab's copy of the room finishes loading, the room's content arrives as a
// whole. Edits made here while it loaded (a new idea typed in the first moment after
// opening the map) must not be thrown away, nor anyone else's edits the room has that
// this tab never saw. So it's a three-way merge, idea by idea (and line by line):
//   base   — what this tab and the room last agreed on (the map as it was opened)
//   local  — this tab now
//   remote — the room now
// What this tab added or changed is kept; what it removed stays removed unless someone
// else changed that same idea meanwhile (their edit is kept rather than lost); a change
// here to an idea removed elsewhere keeps the idea (an idea kept that way brings its
// lines back with it). Everything else is the room's.

export interface MapContent {
  nodes: MindmapNode[];
  edges: MindmapEdge[];
}

// React Flow's own bookkeeping on an item (its measured size, mid-drag flags) isn't an
// edit: two copies that differ only there are the same.
const RUNTIME_FIELDS = new Set(["measured", "dragging", "selected", "resizing"]);

// Fields in a fixed order at every level: a room filled on the server hands its copy
// back in Liveblocks' own key order, and the same idea in another order is no edit.
function itemKey(item: object): string {
  const top: Record<string, unknown> = {};
  for (const k of Object.keys(item).sort()) if (!RUNTIME_FIELDS.has(k)) top[k] = (item as Record<string, unknown>)[k];
  return JSON.stringify(top, (_key, value: unknown) => {
    if (value === top || value === null || typeof value !== "object" || Array.isArray(value)) return value;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) sorted[k] = (value as Record<string, unknown>)[k];
    return sorted;
  });
}

function mergeList<T extends { id: string }>(base: T[], local: T[], remote: T[], keepAnyway?: (item: T) => boolean): T[] {
  const baseKeys = new Map(base.map((x) => [x.id, itemKey(x)]));
  const localIds = new Set(local.map((x) => x.id));
  const mine = new Map(local.filter((x) => baseKeys.get(x.id) !== itemKey(x)).map((x) => [x.id, x]));
  const out: T[] = [];
  const placed = new Set<string>();
  for (const theirs of remote) {
    const removedHere = baseKeys.has(theirs.id) && !localIds.has(theirs.id);
    if (removedHere && baseKeys.get(theirs.id) === itemKey(theirs) && !keepAnyway?.(theirs)) continue;
    out.push(mine.get(theirs.id) ?? theirs);
    placed.add(theirs.id);
  }
  for (const [id, item] of mine) if (!placed.has(id)) out.push(item);
  return out;
}

export function mergeOnJoin(base: MapContent, local: MapContent, remote: MapContent): MapContent {
  const nodes = mergeList(base.nodes, local.nodes, remote.nodes);
  const ids = new Set(nodes.map((n) => n.id));
  // An idea removed here but kept for someone else's edit comes back with its lines.
  const localIds = new Set(local.nodes.map((n) => n.id));
  const keptForThem = new Set(base.nodes.filter((n) => !localIds.has(n.id) && ids.has(n.id)).map((n) => n.id));
  const edges = mergeList(base.edges, local.edges, remote.edges, (e) => keptForThem.has(e.source) || keptForThem.has(e.target))
    // A line to an idea that's gone (removed here while someone else linked to it) goes too.
    .filter((e) => ids.has(e.source) && ids.has(e.target));
  return { nodes, edges };
}

/** Same ideas and lines, ignoring React Flow's bookkeeping. */
export function sameContent(a: MapContent, b: MapContent): boolean {
  const key = (list: object[]) => list.map(itemKey).join("\n");
  return key(a.nodes) === key(b.nodes) && key(a.edges) === key(b.edges);
}
