"use client";

import { useEditorStore } from "@/store/editor-store";

export const EMPTY_CANVAS_HINT = "Double-click to add an idea · Drag a + to connect · Press ? for shortcuts";

export interface EmptyCanvasHintState {
  /** The map this page is for, and the one the store has actually loaded. */
  pageMindmapId: string;
  loadedMindmapId: string | null;
  readOnly: boolean;
  nodeCount: number;
  edgeCount: number;
  /** Content edits since load; the hint is for an untouched map only. */
  revision: number;
  focusedNodeId: string | null;
}

/**
 * Only on a map nobody has started yet: at most one idea, no lines, no edits since
 * it opened, someone who can edit it, not in focus mode. It also waits until the
 * store holds this map. Until the load effect runs, the store still has its
 * defaults (or the previous map), which would flash the hint on a full map.
 */
export function shouldShowEmptyCanvasHint(s: EmptyCanvasHintState): boolean {
  return (
    s.loadedMindmapId === s.pageMindmapId &&
    !s.readOnly &&
    s.nodeCount <= 1 &&
    s.edgeCount === 0 &&
    s.revision === 0 &&
    s.focusedNodeId === null
  );
}

/** One faint line above the dock. Rendered only in canvas view (the shell's choice). */
export function EmptyCanvasHint({ mindmapId }: { mindmapId: string }) {
  const show = useEditorStore((s) =>
    shouldShowEmptyCanvasHint({
      pageMindmapId: mindmapId,
      loadedMindmapId: s.mindmapId,
      readOnly: s.readOnly,
      nodeCount: s.nodes.length,
      edgeCount: s.edges.length,
      revision: s.revision,
      focusedNodeId: s.focusedNodeId,
    }),
  );
  if (!show) return null;
  return (
    <p
      data-empty-canvas-hint
      className="text-muted-foreground pointer-events-none absolute bottom-20 left-1/2 z-10 -translate-x-1/2 text-center text-sm whitespace-nowrap select-none"
    >
      {EMPTY_CANVAS_HINT}
    </p>
  );
}
