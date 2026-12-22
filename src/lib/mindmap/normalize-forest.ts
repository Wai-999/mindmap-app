import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";

// Putting a map's branches back into shape (2b-15). The branches are meant to be a
// forest — each idea hangs from at most one parent, and no branch loops back on
// itself — but content arrives from imports, old saves and collaborators. The tree
// helpers already stop at a loop (so nothing hangs); this is the actual repair.
//
// It runs on import, and on a map that opens with problems only when the person
// presses "Repair structure" (one undo step) — never silently. Ideas are never
// touched and lines are kept where they can be: a second parent's line, or the line
// that closes a loop, becomes a plain link line between the same two ideas.

export interface StructureReport {
  /** Lines to or from an idea that isn't in the map. Removed. */
  missingEnds: number;
  /** Lines from an idea to itself. Removed. */
  selfLoops: number;
  /** A second line with an id already used (the same two ideas). Removed. */
  duplicates: number;
  /** Ideas hanging from more than one parent: the later parents' lines become links. */
  extraParents: number;
  /** Branches that loop back on themselves: one line in each becomes a link. */
  loops: number;
}

export function structureProblemCount(report: StructureReport): number {
  return report.missingEnds + report.selfLoops + report.duplicates + report.extraParents + report.loops;
}

function asLink(edge: MindmapEdge): MindmapEdge {
  return { ...edge, data: { ...edge.data, kind: "link" } };
}

const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

export function normalizeForest(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
): { edges: MindmapEdge[]; report: StructureReport } {
  const report: StructureReport = { missingEnds: 0, selfLoops: 0, duplicates: 0, extraParents: 0, loops: 0 };
  const order = new Map<string, number>();
  nodes.forEach((n, i) => {
    if (!order.has(n.id)) order.set(n.id, i);
  });

  const usedIds = new Set<string>();
  const pairs = new Set<string>(); // ideas already joined by a kept line, either way
  const parentOf = new Map<string, string>();
  const kept: MindmapEdge[] = [];
  // Becomes a link unless the two ideas are already joined (then it just goes).
  const keepAsLink = (e: MindmapEdge) => {
    if (pairs.has(pairKey(e.source, e.target))) return;
    pairs.add(pairKey(e.source, e.target));
    kept.push(asLink(e));
  };

  for (const e of edges) {
    if (!order.has(e.source) || !order.has(e.target)) {
      report.missingEnds++;
      continue;
    }
    if (e.source === e.target) {
      report.selfLoops++;
      continue;
    }
    if (usedIds.has(e.id)) {
      report.duplicates++;
      continue;
    }
    usedIds.add(e.id);
    if (isHierarchyEdge(e)) {
      if (parentOf.has(e.target)) {
        report.extraParents++;
        keepAsLink(e);
        continue;
      }
      parentOf.set(e.target, e.source);
    }
    pairs.add(pairKey(e.source, e.target));
    kept.push(e);
  }

  // Every idea now has at most one parent, so a loop is a chain of parents that comes
  // back to where it started. Walk up from each idea; reaching an idea already on this
  // walk closes a loop. It's opened at the idea that comes first in the map, which
  // becomes a main idea.
  const state = new Map<string, "walking" | "done">();
  const opened = new Set<string>();
  for (const n of nodes) {
    const path: string[] = [];
    let at: string | undefined = n.id;
    while (at !== undefined && !state.has(at)) {
      state.set(at, "walking");
      path.push(at);
      at = parentOf.get(at);
    }
    if (at !== undefined && state.get(at) === "walking") {
      const loop = path.slice(path.indexOf(at));
      opened.add(loop.reduce((a, b) => (order.get(b)! < order.get(a)! ? b : a)));
      report.loops++;
    }
    for (const id of path) state.set(id, "done");
  }
  if (opened.size === 0) return { edges: kept, report };

  return {
    edges: kept.map((e) => (isHierarchyEdge(e) && opened.has(e.target) ? asLink(e) : e)),
    report,
  };
}

/** What normalizeForest would repair, without changing anything. */
export function findStructureProblems(nodes: MindmapNode[], edges: MindmapEdge[]): StructureReport {
  return normalizeForest(nodes, edges).report;
}
