// What fades on the canvas, and how much — one rule for nodes and lines, shared by
// focus mode and Find.
// - Focus mode: everything outside the focused branch fades right back (0.12) and
//   can't be clicked, so the branch is all you work with.
// - Find: ideas that don't match fade less (0.25) and stay clickable — you're looking
//   for something, not shutting the rest away.
// Focus wins where both apply.

import type { MindmapNode } from "@/types/mindmap";

export const FOCUS_DIM = 0.12;
export const FIND_DIM = 0.25;
// How an idea is stacked on screen (3-1): twice its layer, one more while selected —
// so a selected idea (and its + buttons) is above the others on its layer, as React
// Flow's own lift on select did, but never above an idea brought further forward,
// and one sent behind the lines stays there. The one being dragged is above all.
export const DRAGGING_Z = 3_000_000;
export function stackedZ(layer: number | undefined, selected: boolean): number {
  return (layer ?? 0) * 2 + (selected ? 1 : 0);
}

type Ids = ReadonlySet<string> | null;

export interface DimStyle {
  opacity: number;
  pointerEvents?: "none";
}

export function nodeDim(id: string, focused: Ids, found: Ids): DimStyle | null {
  if (focused && !focused.has(id)) return { opacity: FOCUS_DIM, pointerEvents: "none" };
  if (found && !found.has(id)) return { opacity: FIND_DIM };
  return null;
}

/** A line fades with either of its ends. */
export function edgeDim(source: string, target: string, focused: Ids, found: Ids): number | undefined {
  if (focused && !(focused.has(source) && focused.has(target))) return FOCUS_DIM;
  if (found && !(found.has(source) && found.has(target))) return FIND_DIM;
  return undefined;
}

/**
 * The canvas's last pass over its nodes: mirror the selection onto node.selected (so
 * multi-drag moves the whole set together), fade what focus or Find leave out, keep a
 * locked idea from being dragged and stack ideas by layer (3-1, see stackedZ).
 * Untouched nodes are returned as they are, so React Flow can skip them.
 */
export function withSelectionAndDim(
  nodes: MindmapNode[],
  selected: ReadonlySet<string>,
  focused: Ids,
  found: Ids,
): MindmapNode[] {
  return nodes.map((n) => {
    const isSelected = selected.has(n.id);
    const dim = nodeDim(n.id, focused, found);
    const locked = n.data.locked === true;
    const lifted = n.dragging === true;
    if (!isSelected && !dim && !n.selected && !n.style?.opacity && !locked && !lifted && !n.zIndex) return n;
    return {
      ...n,
      selected: isSelected,
      style: { ...n.style, opacity: dim?.opacity, pointerEvents: dim?.pointerEvents },
      zIndex: lifted ? DRAGGING_Z : stackedZ(n.zIndex, isSelected),
      ...(locked ? { draggable: false } : {}),
    };
  });
}
