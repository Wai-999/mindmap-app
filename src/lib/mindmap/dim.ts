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
 * multi-drag moves the whole set together) and fade what focus or Find leave out.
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
    if (!isSelected && !dim && !n.selected && !n.style?.opacity) return n;
    return {
      ...n,
      selected: isSelected,
      style: { ...n.style, opacity: dim?.opacity, pointerEvents: dim?.pointerEvents },
    };
  });
}
