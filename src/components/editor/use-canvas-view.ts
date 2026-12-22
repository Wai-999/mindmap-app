"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNodesInitialized, useReactFlow, useStoreApi, type OnMoveEnd } from "@xyflow/react";

import { useEditorStore } from "@/store/editor-store";
import { readSavedView, saveView, viewShowsAny } from "@/lib/mindmap/viewport-memory";
import { isCanvasScope, isComposingKey } from "@/components/editor/keyboard/shortcut-scope";
import { motionMs } from "@/lib/motion";

// Getting around the canvas (2b-9).

/**
 * Asks the canvas to fit ideas into view: `detail` is their ids, or null for all of
 * them. Shift+1 / Shift+2 send it (use-keyboard-shortcuts), the canvas does it.
 */
export const ZOOM_TO_EVENT = "mindmap:zoom-to";

export function useZoomToListener() {
  const { fitView } = useReactFlow();
  useEffect(() => {
    function onZoomTo(e: Event) {
      const ids = (e as CustomEvent<string[] | null>).detail;
      void fitView({ duration: motionMs(300), padding: 0.2, ...(ids ? { nodes: ids.map((id) => ({ id })) } : {}) });
    }
    window.addEventListener(ZOOM_TO_EVENT, onZoomTo);
    return () => window.removeEventListener(ZOOM_TO_EVENT, onZoomTo);
  }, [fitView]);
}

/**
 * A map opens where it was left on this device; otherwise (or if that view shows no
 * idea any more) it's fitted, as it always was. Decided once per map, when its
 * ideas have been measured. Returns the handler that remembers the view.
 */
export function useViewportMemory(): OnMoveEnd {
  const mindmapId = useEditorStore((s) => s.mindmapId);
  const nodesInitialized = useNodesInitialized();
  const { fitView, setViewport, getNodes } = useReactFlow();
  const flowStore = useStoreApi();
  const settled = useRef<string | null>(null);

  // Layout effect: the view is set before the first paint of the measured ideas.
  useLayoutEffect(() => {
    if (!mindmapId || !nodesInitialized || settled.current === mindmapId) return;
    // Right after switching maps React Flow can still hold the previous map's ideas.
    const ids = new Set(useEditorStore.getState().nodes.map((n) => n.id));
    const shown = getNodes();
    if (shown.length === 0 || shown.some((n) => !ids.has(n.id))) return;
    settled.current = mindmapId;

    const saved = readSavedView(mindmapId);
    const { width, height, nodeLookup } = flowStore.getState();
    const boxes = Array.from(nodeLookup.values(), (n) => ({
      ...n.internals.positionAbsolute,
      width: n.measured.width ?? 0,
      height: n.measured.height ?? 0,
    }));
    if (saved && viewShowsAny(saved, { width, height }, boxes)) void setViewport(saved);
    else void fitView();
  }, [mindmapId, nodesInitialized, fitView, setViewport, getNodes, flowStore]);

  return useCallback((_event, viewport) => {
    const id = useEditorStore.getState().mindmapId;
    // Not before the map's own view is decided (that would save the blank start).
    if (id && settled.current === id) saveView(id, viewport);
  }, []);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Hold Space to move around: dragging anywhere — over ideas too — pans, and the
 * wheel pans instead of zooming. Replaces React Flow's own Space key because the
 * canvas has to know when Space is held (ideas stop dragging so a drag over one
 * pans) — and React Flow's key could still fire inside a text box in one case
 * (Shift held since before the window had focus), swallowing the typed space.
 * Never while typing, composing, with another key held, or outside the canvas (a
 * focused button keeps Space as "press").
 */
export function useSpacePan(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isComposingKey(e) || isTypingTarget(e.target) || !isCanvasScope(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault(); // no page scroll
      setHeld(true);
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") setHeld(false);
    }
    // Switching windows mid-hold never sends the key-up.
    const release = () => setHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, []);
  return held;
}
