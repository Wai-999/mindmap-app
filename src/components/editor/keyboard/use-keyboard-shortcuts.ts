"use client";

import { useEffect } from "react";

import { useEditorStore } from "@/store/editor-store";
import { forceSave } from "@/store/autosave";
import {
  deleteNodeWithUndo,
  deleteNodesOnlyWithUndo,
  deleteSelectedWithUndo,
  removeLinkEdgeWithUndo,
} from "@/lib/mindmap/delete-with-undo";
import { getRootNodes, getHiddenIds, filterVisible } from "@/lib/mindmap/tree-utils";
import { isFrame } from "@/lib/mindmap/frames";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import { useFindStore } from "@/store/find-store";
import { findNodeInDirection, type NavDirection } from "@/lib/mindmap/spatial-nav";
import { connectSelectedWithToast } from "@/lib/mindmap/connect-selected";
import { isCanvasScope, isComposingKey, isHelpKey, keyOf, shouldIgnoreShortcut } from "./shortcut-scope";
import { copyStyleWithToast, duplicateSelectionWithFiles, pasteStyleWithToast } from "./use-clipboard";
import { EDIT_LINK_LABEL_EVENT } from "@/components/editor/edges/mindmap-edge";
import { ZOOM_TO_EVENT } from "@/components/editor/use-canvas-view";
import { OPEN_SHORTCUTS_EVENT } from "./shortcut-events";

export { OPEN_SHORTCUTS_EVENT };

const ARROW_DIRECTIONS: Record<string, NavDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/**
 * Keyboard focus follows a keyboard-driven selection change. A clicked node keeps
 * focus, and React Flow's own Enter/Space on the focused node re-selects it — so
 * after arrowing away, Enter would snap back and add the sibling to the clicked
 * node instead of the one now selected. Only moves focus that is already on a node.
 */
function focusFollowsSelection(id: string) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.classList.contains("react-flow__node")) return;
  const next = Array.from(document.querySelectorAll<HTMLElement>(".react-flow__node")).find(
    (el) => el.dataset.id === id,
  );
  next?.focus({ preventScroll: true });
}

/** What Shift+2 zooms to: the selected ideas that are showing, else a selected link's ends. */
function zoomTargets(): string[] | undefined {
  const { nodes, edges, selectedNodeIds, selectedEdgeId } = useEditorStore.getState();
  const hidden = getHiddenIds(nodes, edges);
  const ideas = selectedNodeIds.filter((id) => !hidden.has(id));
  if (ideas.length > 0) return ideas;
  const link = selectedEdgeId ? edges.find((e) => e.id === selectedEdgeId) : undefined;
  const ends = link ? [link.source, link.target].filter((id) => !hidden.has(id)) : [];
  return ends.length > 0 ? ends : undefined;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA";
}

// Esc steps back out one thing at a time: connect mode, then Find, the inspector (2b-20),
// focus mode. None of them changes the map, so this also works on view-only maps.
// Returns false when there's nothing to step out of (Esc then lets go of the selection).
function stepOut(store: ReturnType<typeof useEditorStore.getState>): boolean {
  const find = useFindStore.getState();
  if (store.connectFromId) store.cancelConnecting();
  else if (find.open) find.closeFind();
  else if (store.inspectorNodeId) store.setInspectorNode(null);
  else if (store.focusedNodeId) store.setFocusedNode(null);
  else return false;
  return true;
}

// endpoint is the full PATCH URL (owner route or a share-link route when editing
// through a share link) — forwarded to forceSave for Cmd+S.
export function useKeyboardShortcuts(endpoint: string) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const store = useEditorStore.getState();
      const editing = isEditableTarget(e.target);
      const isMod = e.metaKey || e.ctrlKey;
      const key = keyOf(e);

      // Force-save works everywhere, even mid-edit — Cmd+S is reflexive muscle memory
      // and should feel meaningful even though autosave already covers the user.
      if (isMod && key === "s" && !isComposingKey(e)) {
        e.preventDefault();
        if (!store.readOnly) void forceSave(endpoint);
        return;
      }

      // Menus, dialogs, the presentation overlay and IME composition own their keys.
      if (shouldIgnoreShortcut(e)) return;

      // "?" opens the shortcuts cheatsheet — also on view-only maps, so it's checked
      // before the read-only early return below.
      if (!editing && !isMod && isHelpKey(e)) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
        return;
      }

      // Cmd/Ctrl+F finds on the canvas (2b-5) — also mid-edit and on view-only maps.
      // Cmd/Ctrl+G / Shift+G step through the matches while it's open. Where there's
      // no canvas (the Outline view) the browser's own find is left to work.
      if (isMod && key === "f" && !e.altKey && !e.shiftKey) {
        if (useFindStore.getState().openFind()) e.preventDefault();
        return;
      }
      if (isMod && key === "g" && !e.altKey && useFindStore.getState().open) {
        e.preventDefault();
        useFindStore.getState().step(e.shiftKey ? -1 : 1);
        return;
      }
      // Escape steps back out of connect mode, Find, the inspector or focus mode first
      // (stepOut) — also on view-only maps; only then (below) does it let go of the selection.
      if (e.key === "Escape" && !editing && stepOut(store)) return;

      // Cmd/Ctrl+A selects every idea that's showing — also on view-only maps, so
      // they can be copied. (Copy/cut/paste themselves: see use-clipboard.ts.)
      if (isMod && key === "a" && !editing && !e.altKey && !e.shiftKey && isCanvasScope(e.target)) {
        e.preventDefault();
        store.selectAll();
        return;
      }

      // Shift+1 shows every idea; Shift+2 zooms to the selected ones — or a selected
      // link's two ends (2b-9). By physical key, so any layout's Shift+1 works. Also
      // on view-only maps. Nothing showing is selected → the key is left alone.
      if (e.shiftKey && !isMod && !e.altKey && !editing && isCanvasScope(e.target)) {
        const ids = e.code === "Digit1" ? null : e.code === "Digit2" ? zoomTargets() : undefined;
        if (ids !== undefined) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent(ZOOM_TO_EVENT, { detail: ids }));
          return;
        }
      }

      if (store.readOnly) return;

      // Undo/redo work everywhere except while actively typing a label, where native
      // contentEditable undo should take over instead. Ctrl+Y is Windows' redo.
      if (isMod && !editing && (key === "z" || (key === "y" && e.ctrlKey && !e.metaKey))) {
        e.preventDefault();
        if (key === "y" || e.shiftKey) store.redo();
        else store.undo();
        return;
      }

      if (editing) return;

      // Escape with nothing left to step out of (above) lets go of the selection.
      if (e.key === "Escape") {
        if (store.selectedNodeIds.length > 0 || store.selectedEdgeId) {
          store.selectNode(null);
          return;
        }
        return;
      }

      // Everything below edits or navigates the canvas, so it only applies when focus
      // is on the canvas/page — not a focused toolbar button or other control.
      if (!isCanvasScope(e.target)) return;

      // Cmd/Ctrl+Alt+C copies the selected idea's look; Cmd/Ctrl+Alt+V puts it on the
      // selected ideas (2b-11). keyOf: Option turns C into "ç" on a Mac. Nothing to
      // act on → the key is left alone.
      if (isMod && e.altKey && !e.shiftKey && (key === "c" || key === "v")) {
        if (key === "c" ? copyStyleWithToast() : pasteStyleWithToast()) e.preventDefault();
        return;
      }

      // Cmd/Ctrl+Alt+G puts a frame around the selected ideas, or an empty one where the
      // pointer last was (3-3). keyOf: Option turns G into "©" on a Mac.
      if (isMod && e.altKey && !e.shiftKey && !editing && key === "g") {
        e.preventDefault();
        store.addFrame();
        return;
      }

      // Shift+Tab is the browser's "focus previous control" — leave it alone rather
      // than treating it as Tab (which would add a child).
      if (e.key === "Tab" && e.shiftKey) return;

      const hiddenIds = getHiddenIds(store.nodes, store.edges);

      // L connects the selected ideas (2 or more). With one selected it starts connect
      // mode from it (2b-2) — the next idea clicked gets linked; L again cancels.
      if (key === "l" && !isMod && !e.altKey && !e.shiftKey) {
        if (store.selectedNodeIds.length >= 2) {
          e.preventDefault();
          connectSelectedWithToast();
          return;
        }
        if (store.connectFromId) {
          e.preventDefault();
          store.cancelConnecting();
          return;
        }
        const one = store.selectedNodeIds.length === 1 ? store.selectedNodeIds[0] : null;
        if (one && !hiddenIds.has(one)) {
          e.preventDefault();
          store.startConnecting(one);
          return;
        }
      }

      if ((e.key === "Delete" || e.key === "Backspace") && store.selectedEdgeId) {
        e.preventDefault();
        removeLinkEdgeWithUndo(store.selectedEdgeId);
        return;
      }

      // Enter or F2 on a selected link types its label (2b-1).
      if ((e.key === "Enter" || e.key === "F2") && store.selectedEdgeId && !isMod && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(EDIT_LINK_LABEL_EVENT, { detail: store.selectedEdgeId }));
        return;
      }

      // Cmd/Ctrl+D: copies of the selected ideas, any kind, one or many.
      if (isMod && key === "d" && !e.altKey && store.selectedNodeIds.length > 0) {
        e.preventDefault();
        duplicateSelectionWithFiles(endpoint);
        return;
      }

      // A marquee/Cmd-click selection of several nodes deletes as one undoable step.
      if ((e.key === "Delete" || e.key === "Backspace") && store.selectedNodeIds.length > 1) {
        e.preventDefault();
        // Never delete ideas the user can't currently see (inside a collapsed branch).
        const visibleSelection = store.selectedNodeIds.filter((id) => !hiddenIds.has(id));
        if (visibleSelection.length === 0) return;
        if (visibleSelection.length !== store.selectedNodeIds.length) {
          store.setSelectedNodeIds(visibleSelection);
        }
        // Cmd/Ctrl+Delete: only these ideas go; what hangs off them moves up.
        if (isMod) {
          deleteNodesOnlyWithUndo(visibleSelection);
          return;
        }
        deleteSelectedWithUndo();
        return;
      }

      // Arrow-key node selection — the one thing that makes the canvas usable
      // without a mouse at all: every other shortcut below needs a selection to
      // act on, and until now the only way to get one was to click a node.
      // Direction is resolved geometrically (see spatial-nav.ts), not from the
      // tree structure, since a hierarchy edge can render to either side of its
      // parent and the canvas also supports top-down/radial layouts.
      // Cmd/Ctrl+Arrow adds an idea in that direction (the same as the node's "+"
      // on that side); plain arrows below keep navigating. Shift+Cmd/Ctrl+Up/Down adds
      // one in the idea's list instead — on a main idea, a first/last child rather than
      // a vertical branch (3-4); elsewhere the same as without Shift.
      const inStack = e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown");
      if (isMod && e.key in ARROW_DIRECTIONS && !e.altKey && (!e.shiftKey || inStack)) {
        e.preventDefault();
        const id = store.selectedNodeId;
        if (id && !hiddenIds.has(id)) {
          if (inStack) store.addDirectionalNode(id, ARROW_DIRECTIONS[e.key], { inStack });
          else store.addDirectionalNode(id, ARROW_DIRECTIONS[e.key]);
        }
        return;
      }

      if (e.key in ARROW_DIRECTIONS) {
        e.preventDefault();
        const direction = ARROW_DIRECTIONS[e.key];

        const { nodes: visible } = filterVisible(store.nodes, store.edges, hiddenIds);
        const focusedSet = getFocusedSubtree(store.edges, store.focusedNodeId);
        // Arrows go from idea to idea: a frame (3-3) is only ever where they start from.
        const navigable = (focusedSet ? visible.filter((n) => focusedSet.has(n.id)) : visible).filter(
          (n) => !isFrame(n) || n.id === store.selectedNodeId,
        );

        if (!store.selectedNodeId) {
          // Cold start — nothing selected yet, so there's no origin point to
          // navigate from. A root reads as the natural place to begin.
          const first = getRootNodes(navigable, store.edges)[0] ?? navigable[0];
          if (first) {
            store.selectNode(first.id);
            focusFollowsSelection(first.id);
          }
          return;
        }

        const nextId = findNodeInDirection(navigable, store.selectedNodeId, direction);
        if (nextId) {
          store.selectNode(nextId);
          focusFollowsSelection(nextId);
        }
        return;
      }

      const selectedId = store.selectedNodeId;
      if (!selectedId || hiddenIds.has(selectedId)) return;

      // F2 (the conventional rename key — Windows Explorer, and most desktop
      // mind-mapping tools) opens the selected node for editing. Deliberately a
      // separate key from Enter, which stays "add a sibling" — that's the app's
      // own marketed core loop ("Tab to branch, Enter for a new idea"), not
      // something an editing shortcut should quietly repurpose.
      if (e.key === "F2") {
        e.preventDefault();
        store.setEditingNode(selectedId);
        return;
      }

      if (e.key === "Tab") {
        e.preventDefault();
        store.addChildNode(selectedId);
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        // A root's "sibling" is a new primary idea (addSiblingNode falls through to
        // addRootNode for a parentless node), so this only returns null if selectedId
        // doesn't resolve to a real node at all — defensive fallback, not the normal path.
        const siblingId = store.addSiblingNode(selectedId);
        if (!siblingId) store.setEditingNode(selectedId);
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (isMod) deleteNodesOnlyWithUndo([selectedId]);
        else deleteNodeWithUndo(selectedId);
        return;
      }
    }

    // A clicked node keeps keyboard focus, and React Flow's own keydown handler on
    // it nudges the selected node 5px on EVERY arrow key and marks the event
    // handled — so arrows (documented as "move selection") and Cmd/Ctrl+Arrow
    // ("add an idea") would only nudge. For those keys the app's handler runs first
    // and React Flow's nudge is stopped; Alt/Option+Arrow still reaches it, so
    // keyboard moving remains. (A multi-selection box keeps nudging as a group.)
    function handleFocusedNodeArrow(e: KeyboardEvent) {
      if (!(e.key in ARROW_DIRECTIONS) || e.altKey) return;
      if (!(e.target instanceof Element) || !e.target.classList.contains("react-flow__node")) return;
      e.stopPropagation();
      handleKeyDown(e);
    }

    // Esc on an idea or inside one (ⓘ, the fold knob): React Flow takes it as "unselect
    // this idea", before handleKeyDown hears it. When Esc is first stepping out of
    // something else — connect mode, Find, the inspector, focus mode (2b-20) — that step
    // runs here instead and the selection stays for the next Esc. (Lines can't take
    // focus: edgesFocusable is off.)
    function handleEscapeOnElement(e: KeyboardEvent) {
      if (e.key !== "Escape" || !(e.target instanceof Element) || !e.target.closest(".react-flow__node")) return;
      if (shouldIgnoreShortcut(e) || isEditableTarget(e.target)) return;
      if (stepOut(useEditorStore.getState())) e.stopPropagation();
    }

    window.addEventListener("keydown", handleFocusedNodeArrow, true);
    window.addEventListener("keydown", handleEscapeOnElement, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleFocusedNodeArrow, true);
      window.removeEventListener("keydown", handleEscapeOnElement, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [endpoint]);
}
