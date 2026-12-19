import type { MindmapEdge } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";

/** Handle ids of the "+" controls (node-chrome.tsx): `plus-up`, `plus-right`, … */
export const PLUS_HANDLE_PREFIX = "plus-";

/**
 * How far around the source node a released connection still counts as "let go
 * back on it" — far enough to cover the "+" ring (the knot-side "+" reaches 44px
 * out), so dragging a "+" out and back to where it started cancels instead of
 * dropping a new idea on top of the node.
 */
export const CANCEL_MARGIN_PX = 44;

export type ConnectionBlocker = "same" | "branch" | "link";

/** Why `a` and `b` can't get a new link, or null if they can. One connection per pair. */
export function connectionBlocker(edges: MindmapEdge[], a: string, b: string): ConnectionBlocker | null {
  if (a === b) return "same";
  const existing = edges.find(
    (e) => (e.source === a && e.target === b) || (e.source === b && e.target === a),
  );
  if (!existing) return null;
  return isHierarchyEdge(existing) ? "branch" : "link";
}

export function blockerMessage(blocker: ConnectionBlocker): string {
  return blocker === "branch"
    ? "Those ideas are already connected by their branch"
    : blocker === "link"
      ? "Those ideas are already connected"
      : "An idea can't connect to itself";
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ConnectEndAction = "cancel" | "child" | "linked";

/**
 * A connection released on empty canvas (not on another node):
 *   - back on, or right around, the node it started from → nothing
 *   - from the left/right "+" → a child idea there (same as clicking it, but placed
 *     where it was dropped)
 *   - from the up/down "+" or a border strip → a linked idea there (as before)
 */
export function resolveConnectEnd(
  fromHandleId: string | null | undefined,
  drop: { x: number; y: number },
  fromRect: Rect,
  margin = CANCEL_MARGIN_PX,
): ConnectEndAction {
  const nearSource =
    drop.x >= fromRect.x - margin &&
    drop.x <= fromRect.x + fromRect.width + margin &&
    drop.y >= fromRect.y - margin &&
    drop.y <= fromRect.y + fromRect.height + margin;
  if (nearSource) return "cancel";
  if (fromHandleId === `${PLUS_HANDLE_PREFIX}left` || fromHandleId === `${PLUS_HANDLE_PREFIX}right`) return "child";
  return "linked";
}

/**
 * Links for "Connect selected": each selected idea to the primary one (the last
 * selected) — for two ideas, just the one link. Pairs already connected (by a
 * branch or a link) are skipped.
 */
export function planSelectedConnections(
  edges: MindmapEdge[],
  selectedIds: string[],
  primaryId: string | null,
): [string, string][] {
  if (!primaryId || !selectedIds.includes(primaryId)) return [];
  return [...new Set(selectedIds)]
    .filter((id) => id !== primaryId && !connectionBlocker(edges, id, primaryId))
    .map((id) => [id, primaryId]);
}
