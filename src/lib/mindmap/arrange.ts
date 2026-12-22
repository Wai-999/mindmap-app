import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { getChildIds } from "@/lib/mindmap/tree-utils";

// Arrange (2b-10, C03-slim): line selected ideas up along one side of the box around
// them, or space them evenly. Pure — the store turns the result into one undo step.

export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";
export type Positions = Record<string, { x: number; y: number }>;

/** Lining up needs two ideas; spacing evenly needs three (two ends and one between). */
export const MIN_TO_ALIGN = 2;
export const MIN_TO_DISTRIBUTE = 3;

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxesOf(nodes: MindmapNode[], ids: string[]): Box[] {
  const wanted = new Set(ids);
  return nodes
    .filter((n) => wanted.has(n.id))
    .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y, ...getNodeSize(n) }));
}

/** Where each idea goes to line up; ideas already in line are left out. */
export function alignPositions(nodes: MindmapNode[], ids: string[], to: AlignTo): Positions {
  const boxes = boxesOf(nodes, ids);
  if (boxes.length < MIN_TO_ALIGN) return {};
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));

  const out: Positions = {};
  for (const b of boxes) {
    let { x, y } = b;
    if (to === "left") x = left;
    else if (to === "center") x = (left + right) / 2 - b.width / 2;
    else if (to === "right") x = right - b.width;
    else if (to === "top") y = top;
    else if (to === "middle") y = (top + bottom) / 2 - b.height / 2;
    else y = bottom - b.height;
    if (x !== b.x || y !== b.y) out[b.id] = { x, y };
  }
  return out;
}

/**
 * Equal gaps between the ideas along one axis, in their current order there (by
 * centre). The two outer ideas stay put; the ones between move.
 */
export function distributePositions(nodes: MindmapNode[], ids: string[], axis: DistributeAxis): Positions {
  const boxes = boxesOf(nodes, ids);
  if (boxes.length < MIN_TO_DISTRIBUTE) return {};
  const pos = axis === "horizontal" ? "x" : "y";
  const size = axis === "horizontal" ? "width" : "height";
  const sorted = [...boxes].sort((a, b) => a[pos] + a[size] / 2 - (b[pos] + b[size] / 2));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = last[pos] + last[size] - first[pos];
  const gap = (span - sorted.reduce((sum, b) => sum + b[size], 0)) / (sorted.length - 1);

  const out: Positions = {};
  let at = first[pos];
  for (const b of sorted.slice(0, -1)) {
    // Exact: spacing evenly again repeats the same sums, so an even row stays put.
    if (at !== b[pos]) out[b.id] = { x: b.x, y: b.y, [pos]: at };
    at += b[size] + gap;
  }
  return out;
}

/**
 * The moved ideas plus their branches: each moved idea's ideas below it go along by
 * the same amount — as when dragging (2a-8) — down to any idea that was itself
 * arranged (selected), which carries its own branch.
 */
export function withBranches(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  arranged: string[],
  moved: Positions,
): Positions {
  const own = new Set(arranged);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: Positions = { ...moved };
  for (const [id, to] of Object.entries(moved)) {
    const from = byId.get(id);
    if (!from) continue;
    const dx = to.x - from.position.x;
    const dy = to.y - from.position.y;
    const seen = new Set<string>([id]);
    const stack = getChildIds(edges, id);
    while (stack.length > 0) {
      const childId = stack.pop()!;
      if (seen.has(childId) || own.has(childId)) continue;
      seen.add(childId);
      const child = byId.get(childId);
      if (!child) continue;
      out[childId] = { x: child.position.x + dx, y: child.position.y + dy };
      stack.push(...getChildIds(edges, childId));
    }
  }
  return out;
}
