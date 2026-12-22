"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ResizeDragEvent, ResizeParams } from "@xyflow/react";

import { useEditorStore } from "@/store/editor-store";
import { scaledFontSize, stickyFontSize, type ResizeTextMode } from "@/lib/mindmap/node-style";

interface Gesture {
  mode: "scale" | "pin";
  font: number;
  width: number;
  height: number;
  text: string;
}

function fontFor(g: Gesture, width: number, height: number): number {
  if (g.mode === "scale") return scaledFontSize(g.font, g.width, width);
  // A sticky keeps its text size; a paper too small for it shrinks the text to fit.
  return Math.min(g.font, stickyFontSize(width, height, g.text));
}

/**
 * The text side of a corner drag (2b-8). While dragging, the label's font lives
 * here (`liveFont`, drawn instead of the stored one); on release it is written once
 * with setResizedFontSize — inside the undo step commitBeforeDrag opened at the
 * start, so one ⌘Z restores both the size and the font.
 *
 * The callbacks never change identity (they read the latest mode/font from refs),
 * so React Flow's resize control isn't rebuilt on every frame of the drag.
 */
export function useResizeText(id: string, mode: ResizeTextMode | null, drawnFont: number) {
  const [liveFont, setLiveFont] = useState<number | null>(null);
  const latest = useRef({ mode, drawnFont });
  useLayoutEffect(() => {
    latest.current = { mode, drawnFont };
  }, [mode, drawnFont]);
  const gesture = useRef<Gesture | null>(null);

  const onResizeStart = useCallback(
    (_e: ResizeDragEvent, p: ResizeParams) => {
      const store = useEditorStore.getState();
      // One undo entry per whole resize, not one per pointer-move frame.
      store.commitBeforeDrag();
      const { mode: m, drawnFont: font } = latest.current;
      if (m !== "scale" && m !== "pin") {
        gesture.current = null;
        return;
      }
      const text = store.nodes.find((n) => n.id === id)?.data.label ?? "";
      gesture.current = { mode: m, font, width: p.width, height: p.height, text };
      setLiveFont(font);
    },
    [id],
  );

  const onResize = useCallback((_e: ResizeDragEvent, p: ResizeParams) => {
    const g = gesture.current;
    if (g) setLiveFont(fontFor(g, p.width, p.height));
  }, []);

  const onResizeEnd = useCallback(
    (_e: ResizeDragEvent, p: ResizeParams) => {
      const g = gesture.current;
      gesture.current = null;
      if (!g) return;
      setLiveFont(null);
      // A press on a corner that didn't move changes nothing (and pins nothing).
      if (p.width === g.width && p.height === g.height) return;
      useEditorStore.getState().setResizedFontSize(id, fontFor(g, p.width, p.height));
    },
    [id],
  );

  return { liveFont, onResizeStart, onResize, onResizeEnd };
}
