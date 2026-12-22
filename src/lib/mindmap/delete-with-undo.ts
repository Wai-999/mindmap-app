import { toast } from "sonner";

import { useEditorStore, type DeleteResult } from "@/store/editor-store";

const undoAction = { label: "Undo", onClick: () => useEditorStore.getState().undo() };

/** "1 locked idea stayed" — locked ideas a delete or cut left where they are (3-1). */
export function lockedStayed(kept: number): string {
  return kept === 1 ? "1 locked idea stayed" : `${kept} locked ideas stayed`;
}

/**
 * After a delete: what went, with Undo — and any locked ideas that stayed. When
 * nothing could go, why (no Undo: nothing changed).
 */
function deleteToast(result: DeleteResult, deleted: string) {
  if (result.removed === 0) {
    if (result.kept > 0) {
      toast(result.kept === 1 ? "It's locked — unlock it to delete it" : `${result.kept} ideas are locked — unlock them to delete them`);
    }
    return;
  }
  toast(result.kept > 0 ? `${deleted} · ${lockedStayed(result.kept)}` : deleted, { action: undoAction });
}

// Shared by the keyboard shortcut and the toolbar button so both delete paths give
// the same "toast with Undo" affordance instead of a blocking confirm dialog — the
// action is already one keystroke away from being reverted, so a modal is friction
// without much safety benefit. Any node, including a primary idea (root), can be
// deleted — a mindmap can hold several independent roots, so removing one doesn't
// leave the canvas without an entry point, and even an empty canvas is a valid state
// (the toolbar's Insert menu is the recovery path).
export function deleteNodeWithUndo(nodeId: string, message?: string): DeleteResult {
  // A frame (3-3) goes on its own: the ideas in it were never part of it.
  const frame = useEditorStore.getState().nodes.find((n) => n.id === nodeId)?.data.frame === true;
  const result = useEditorStore.getState().deleteNodeAndSubtree(nodeId);
  deleteToast(result, message ?? (frame ? "Frame deleted — its ideas stay" : "Idea deleted"));
  return result;
}

// Delete the idea(s) but keep what hangs off them: children move up a level.
export function deleteNodesOnlyWithUndo(nodeIds: string[]): DeleteResult {
  const result = useEditorStore.getState().deleteNodesOnly(nodeIds);
  const n = result.removed;
  deleteToast(result, n === 1 ? "Idea deleted — its ideas moved up" : `${n} ideas deleted — their ideas moved up`);
  return result;
}

// Every selected idea with its branch (the dock's bulk delete and the selection's
// right-click menu).
export function deleteSelectedWithUndo(): DeleteResult {
  const result = useEditorStore.getState().deleteSelectedNodes();
  deleteToast(result, result.removed === 1 ? "Idea deleted" : `${result.removed} ideas deleted`);
  return result;
}

// Same toast-with-Undo affordance for removing a free-form link edge.
export function removeLinkEdgeWithUndo(edgeId: string) {
  const store = useEditorStore.getState();
  store.removeLinkEdge(edgeId);
  toast("Connection removed", {
    action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
  });
}
