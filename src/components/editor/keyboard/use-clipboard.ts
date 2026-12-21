"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { useEditorStore, type PasteResult } from "@/store/editor-store";
import {
  buildClipboard,
  CLIPBOARD_MIME,
  MAX_MAP_NODES,
  parseClipboard,
  pasteParent,
  serializeClipboard,
  type ClipboardPayload,
} from "@/lib/mindmap/clipboard";
import { copyFilesInto } from "@/lib/mindmap/copy-files";
import { belowEverything, outlinePayload, routeForeignPaste } from "@/lib/mindmap/paste-text";
import { getLastCanvasPoint } from "@/lib/mindmap/canvas-cursor";
import { placeFilesOnCanvas } from "@/components/editor/use-upload-files";
import { shortLabel } from "@/lib/mindmap/node-label";
import { getHiddenIds } from "@/lib/mindmap/tree-utils";

// Copy / cut / paste of ideas through the system clipboard (2a-11). These are the
// browser's own copy/cut/paste events, so the Edit menu, the keyboard (any layout)
// and the right-click menu all work the same; typing in a text box keeps its own
// text copy and paste.

// Surfaces whose copy/paste isn't about the canvas.
const OTHER_SURFACES = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]";

// The last thing copied here: if another app or the system drops the app's own
// clipboard type but keeps the text, a paste of that same text still pastes ideas.
let lastCopied: { text: string; json: string } | null = null;

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA";
}

function belongsElsewhere(e: ClipboardEvent): boolean {
  if (e.defaultPrevented || isTextTarget(e.target)) return true;
  if (e.target instanceof Element && e.target.closest(OTHER_SURFACES)) return true;
  if (document.querySelector('[aria-modal="true"]')) return true;
  // Text picked out with the mouse (a note, a label) copies as text.
  const selection = window.getSelection();
  return e.type !== "paste" && !!selection && !selection.isCollapsed && selection.toString().trim() !== "";
}

function write(e: ClipboardEvent, payload: ClipboardPayload) {
  const { json, text } = serializeClipboard(payload);
  e.clipboardData!.setData("text/plain", text);
  e.clipboardData!.setData(CLIPBOARD_MIME, json);
  lastCopied = { text, json };
  e.preventDefault();
}

/** What the clipboard holds, if it's ideas from this app. */
export function readClipboard(data: DataTransfer | null): ClipboardPayload | null {
  if (!data) return null;
  const own = data.getData(CLIPBOARD_MIME);
  if (own) return parseClipboard(own);
  const text = data.getData("text/plain");
  return lastCopied && text && text === lastCopied.text ? parseClipboard(lastCopied.json) : null;
}

const undoAction = { label: "Undo", onClick: () => useEditorStore.getState().undo() };

/** Shared by paste and duplicate: copy the files along, and say what went wrong. */
function afterPaste(endpoint: string, sourceMapId: string | null, result: PasteResult) {
  if (!result.ok) {
    if (result.reason === "too-many") {
      toast.error(`A map holds up to ${MAX_MAP_NODES.toLocaleString()} ideas — paste fewer at a time`);
    }
    return;
  }
  if (result.parentId) {
    const parent = useEditorStore.getState().nodes.find((n) => n.id === result.parentId);
    if (parent) toast(`Pasted under “${shortLabel(parent, 40)}”`, { action: undoAction });
  }
  if (result.files.length > 0) {
    void copyFilesInto(endpoint, sourceMapId, result.files).then((failed) => {
      if (failed > 0) {
        toast.error(failed === 1 ? "A picture or file couldn't be copied" : `${failed} pictures or files couldn't be copied`);
      }
    });
  }
}

export function pasteClipboard(endpoint: string, payload: ClipboardPayload) {
  const s = useEditorStore.getState();
  const parentId = pasteParent(s.nodes, s.selectedNodeIds, getHiddenIds(s.nodes, s.edges), payload);
  afterPaste(endpoint, payload.mapId, s.pasteNodes(payload, { parentId }));
}

/**
 * Something from outside the app (pasted, or dropped at `at`): pictures and files
 * become cards; a link or text becomes ideas — under the one selected idea when
 * pasting, else free at the pointer / drop point. Returns false if there was nothing
 * usable, so the caller leaves the event alone.
 */
export function pasteForeign(endpoint: string, data: DataTransfer, at?: { x: number; y: number }): boolean {
  const route = routeForeignPaste({
    files: Array.from(data.files ?? []),
    text: data.getData("text/plain"),
    html: data.getData("text/html"),
  });
  if (!route) return false;
  if (route.kind === "files") {
    void placeFilesOnCanvas(endpoint, route.files, at);
    return true;
  }
  const s = useEditorStore.getState();
  const hidden = getHiddenIds(s.nodes, s.edges);
  const built = outlinePayload(route.items, s.nodes, s.edges, null);
  const parentId = at ? null : pasteParent(s.nodes, s.selectedNodeIds, hidden, built);
  // Coloured for where they go: as children of the selected idea, or as new main ideas.
  const { nodes, edges } = parentId ? outlinePayload(route.items, s.nodes, s.edges, parentId) : built;
  const place = parentId ? undefined : (at ?? getLastCanvasPoint() ?? belowEverything(s.nodes, nodes));
  afterPaste(endpoint, null, s.pasteNodes({ app: "mindmap", v: 1, mapId: null, nodes, edges, files: [] }, { parentId, at: place }));
  if (route.skipped > 0) {
    toast(route.skipped === 1 ? "1 line couldn't become an idea" : `${route.skipped} lines couldn't become ideas`);
  }
  return true;
}

/** Cmd/Ctrl+D: copies of the selected ideas (any kind), files included. */
export function duplicateSelectionWithFiles(endpoint: string) {
  const s = useEditorStore.getState();
  afterPaste(endpoint, s.mindmapId, s.duplicateSelection());
}

// endpoint: the map's API base (/api/mindmaps/{id}, or /api/shared/{token}).
export function useClipboard(endpoint: string) {
  useEffect(() => {
    function onCopy(e: ClipboardEvent) {
      if (belongsElsewhere(e) || !e.clipboardData) return;
      // Copying works on view-only maps too.
      const s = useEditorStore.getState();
      const hidden = getHiddenIds(s.nodes, s.edges);
      const ids = s.selectedNodeIds.filter((id) => !hidden.has(id));
      const payload = buildClipboard(s.nodes, s.edges, s.attachments, ids, s.mindmapId);
      if (payload) write(e, payload);
    }

    function onCut(e: ClipboardEvent) {
      if (belongsElsewhere(e) || !e.clipboardData || useEditorStore.getState().readOnly) return;
      const payload = useEditorStore.getState().cutSelected();
      if (!payload) return;
      write(e, payload);
      const n = payload.nodes.length;
      toast(n === 1 ? "Idea cut" : `${n} ideas cut`, { action: undoAction });
    }

    function onPaste(e: ClipboardEvent) {
      if (belongsElsewhere(e) || useEditorStore.getState().readOnly) return;
      const payload = readClipboard(e.clipboardData);
      if (payload) {
        e.preventDefault();
        pasteClipboard(endpoint, payload);
      } else if (e.clipboardData && pasteForeign(endpoint, e.clipboardData)) {
        e.preventDefault();
      }
    }

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [endpoint]);
}
