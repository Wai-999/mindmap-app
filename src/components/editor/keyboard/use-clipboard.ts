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
import { convertArrivedIdeas } from "@/components/editor/zawgyi-ideas";
import { isLocked } from "@/lib/mindmap/layers";
import { lockedStayed } from "@/lib/mindmap/delete-with-undo";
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

// Copy/Cut picked in a right-click menu (2b-4): focus is in the menu then, which the
// handlers below would take as "not about the canvas" — this says it is, for the one
// command the menu runs, and records whether the browser actually fired the event.
let menuCommand: { type: "copy" | "cut"; handled: boolean } | null = null;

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
export function readClipboard(data: Pick<DataTransfer, "getData"> | null): ClipboardPayload | null {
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

/** Pastes under the one selected idea when that fits, else free — at `at` when given. */
export function pasteClipboard(endpoint: string, payload: ClipboardPayload, at?: { x: number; y: number }) {
  const s = useEditorStore.getState();
  const parentId = at ? null : pasteParent(s.nodes, s.selectedNodeIds, getHiddenIds(s.nodes, s.edges), payload);
  afterPaste(endpoint, payload.mapId, s.pasteNodes(payload, { parentId, at }));
}

/**
 * Something from outside the app (pasted, or dropped at `at`): pictures and files
 * become cards; a link or text becomes ideas — under the one selected idea when
 * pasting, else free at the pointer / drop point. Returns false if there was nothing
 * usable, so the caller leaves the event alone.
 */
export function pasteForeign(
  endpoint: string,
  data: { files?: ArrayLike<File> | null; getData(type: string): string },
  at?: { x: number; y: number },
): boolean {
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
  const result = s.pasteNodes({ app: "mindmap", v: 1, mapId: null, nodes, edges, files: [] }, { parentId, at: place });
  afterPaste(endpoint, null, result);
  // 3z: text in Zawgyi becomes Unicode a moment later, with its own Undo.
  if (result.ok) void convertArrivedIdeas([...result.idMap.values()]);
  if (route.skipped > 0) {
    toast(route.skipped === 1 ? "1 line couldn't become an idea" : `${route.skipped} lines couldn't become ideas`);
  }
  return true;
}

/**
 * Copy or Cut from a right-click menu, for the selected ideas. Runs the browser's own
 * command, so the same handlers and clipboard formats apply as with the keyboard; if
 * the browser won't fire it, copies the text directly (pasting here still gets the
 * ideas back: see lastCopied).
 */
export function clipboardFromMenu(type: "copy" | "cut") {
  // The copy/cut handler sets `handled` while execCommand runs (it fires synchronously).
  const command: { type: "copy" | "cut"; handled: boolean } = { type, handled: false };
  menuCommand = command;
  try {
    document.execCommand?.(type);
  } catch {
    // Not supported here: the direct route below.
  } finally {
    menuCommand = null;
  }
  if (command.handled) return;

  const s = useEditorStore.getState();
  if (type === "cut" && s.readOnly) return;
  const hidden = getHiddenIds(s.nodes, s.edges);
  const payload =
    type === "cut"
      ? s.cutSelected()
      : buildClipboard(s.nodes, s.edges, s.attachments, s.selectedNodeIds.filter((id) => !hidden.has(id)), s.mindmapId);
  if (!payload) return;
  const { json, text } = serializeClipboard(payload);
  lastCopied = { text, json };
  void navigator.clipboard?.writeText(text).catch(() => undefined);
  if (type === "cut") cutToast(payload);
}

/**
 * Paste from a right-click menu: reads the clipboard (the browser may ask first).
 * The app's own copy comes back as ideas; other text as an outline. `at`: where on
 * the canvas ("Paste here"); without it, under the selected idea like ⌘V.
 */
export async function pasteFromMenu(endpoint: string, at?: { x: number; y: number }) {
  if (useEditorStore.getState().readOnly) return;
  let text: string;
  try {
    text = (await navigator.clipboard?.readText()) ?? "";
  } catch {
    toast(`The clipboard can't be read from here — press ${modKeyLabel()}V to paste`);
    return;
  }
  const source = { files: [], getData: (type: string) => (type === "text/plain" ? text : "") };
  // Reading gives plain text only, so the app's own last copy is recognised by its text.
  const own = readClipboard(source);
  if (own) {
    pasteClipboard(endpoint, own, at);
    return;
  }
  if (!pasteForeign(endpoint, source, at)) toast("Nothing to paste");
}

/** "⌘" on a Mac, "Ctrl+" elsewhere — for shortcut hints. */
export function modKeyLabel(): string {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl+";
}

/** "⇧" on a Mac, "Shift+" elsewhere — for shortcut hints. */
export function shiftKeyLabel(): string {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⇧" : "Shift+";
}

function cutToast(payload: ClipboardPayload) {
  // After the cut: locked ideas were copied but stay where they are — a chosen one
  // with its whole branch (3-1). Counted from what's still on the map.
  const copied = new Set(payload.nodes.map((n) => n.id));
  const left = useEditorStore.getState().nodes.filter((n) => copied.has(n.id));
  const kept = left.filter(isLocked).length;
  const n = payload.nodes.length - left.length;
  if (n === 0) {
    toast(kept === 1 ? "Copied — it's locked, so it stays" : "Copied — they're locked, so they stay");
    return;
  }
  const cut = n === 1 ? "Idea cut" : `${n} ideas cut`;
  toast(kept > 0 ? `${cut} · ${lockedStayed(kept)}` : cut, { action: undoAction });
}

/** "⌥⌘" on a Mac, "Ctrl+Alt+" elsewhere — for the Copy/Paste Style hints. */
export function altModKeyLabel(): string {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌥⌘" : "Ctrl+Alt+";
}

/** Copy Style (2b-11): the selected idea's look. False when nothing showing is selected. */
export function copyStyleWithToast(): boolean {
  if (!useEditorStore.getState().copyStyle()) return false;
  toast(`Style copied — select ideas and press ${altModKeyLabel()}V to paste it`);
  return true;
}

/**
 * Paste Style (2b-11) onto the selected ideas, as one undo step (the store refuses
 * on a view-only map). False when there's nothing showing selected to paste onto.
 */
export function pasteStyleWithToast(): boolean {
  const s = useEditorStore.getState();
  const hidden = getHiddenIds(s.nodes, s.edges);
  if (!s.selectedNodeIds.some((id) => !hidden.has(id))) return false;
  if (!s.copiedStyle) {
    toast(`Copy a style first — select an idea and press ${altModKeyLabel()}C`);
    return true;
  }
  s.pasteStyle();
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
      const fromMenu = menuCommand?.type === "copy";
      if ((!fromMenu && belongsElsewhere(e)) || !e.clipboardData) return;
      // Copying works on view-only maps too.
      const s = useEditorStore.getState();
      const hidden = getHiddenIds(s.nodes, s.edges);
      const ids = s.selectedNodeIds.filter((id) => !hidden.has(id));
      const payload = buildClipboard(s.nodes, s.edges, s.attachments, ids, s.mindmapId);
      if (!payload) return;
      write(e, payload);
      if (fromMenu) menuCommand!.handled = true;
    }

    function onCut(e: ClipboardEvent) {
      const fromMenu = menuCommand?.type === "cut";
      if ((!fromMenu && belongsElsewhere(e)) || !e.clipboardData || useEditorStore.getState().readOnly) return;
      const payload = useEditorStore.getState().cutSelected();
      if (!payload) return;
      write(e, payload);
      if (fromMenu) menuCommand!.handled = true;
      cutToast(payload);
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
