"use client";

import { memo, useEffect, useRef } from "react";
import { NodeResizeControl, type NodeProps } from "@xyflow/react";
import { Lock } from "lucide-react";

import type { MindmapNode as MindmapNodeType } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { inkColor } from "@/lib/mindmap/color";
import { nodeById } from "@/lib/mindmap/graph-index";
import { FRAME_MAX_SIDE, FRAME_MIN_SIZE } from "@/lib/mindmap/frames";
import { consumeEditClickPoint } from "@/lib/mindmap/canvas-cursor";
import { EditableLabel } from "@/components/editor/nodes/editable-label";
import { replaceInSavedLabel } from "@/components/editor/zawgyi-ideas";
import { useRemoteSelectors } from "@/components/editor/collab/use-remote-selectors";
import { myanmarTextProps } from "@/lib/i18n/script";
import { cn } from "@/lib/utils";

const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

// A frame's edges, as strips just inside its border: what (with the title) takes the
// pointer, so a frame can be picked up or selected by its edge.
const EDGE_STRIPS = ["inset-x-0 top-0 h-2", "inset-x-0 bottom-0 h-2", "inset-y-0 left-0 w-2", "inset-y-0 right-0 w-2"];

function caretToEnd(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * A frame (3-3; lib/mindmap/frames.ts): a tinted region with its title at the top
 * left. The canvas makes the frame itself let the pointer through (withSelectionAndDim)
 * — a press inside it pans, draws a selection box (Shift) or makes an idea
 * (double-click), and reaches the ideas in it — so only the title, the edges and the
 * corners here take it back: drag them to move the frame and what's in it, double-click
 * the title to rename it.
 */
function FrameNodeImpl({ id }: NodeProps<MindmapNodeType>) {
  const own = (s: { nodes: MindmapNodeType[] }) => nodeById(s.nodes).get(id);
  const label = useEditorStore((s) => own(s)?.data.label ?? "");
  const color = inkColor(useEditorStore((s) => own(s)?.data.color));
  const locked = useEditorStore((s) => own(s)?.data.locked ?? false);
  const selected = useEditorStore((s) => s.selectedNodeIds.includes(id));
  const isEditing = useEditorStore((s) => s.editingNodeId === id);
  const readOnly = useEditorStore((s) => s.readOnly);
  const remote = useRemoteSelectors(id)[0];
  const editableRef = useRef<HTMLDivElement>(null);
  const myanmar = myanmarTextProps(label);

  // Focus the title once React Flow shows the frame (a new one is hidden until measured).
  useEffect(() => {
    if (!isEditing || !editableRef.current) return;
    const el = editableRef.current;
    let frame = 0;
    let attempts = 0;
    const tryFocus = () => {
      el.focus();
      if (document.activeElement !== el) {
        if (attempts++ < 60) frame = requestAnimationFrame(tryFocus);
        return;
      }
      // A title is short: the caret goes to its end. The double-click's point is used
      // up all the same, or the next idea opened from the keyboard would put its caret
      // where this click was.
      consumeEditClickPoint();
      caretToEnd(el);
    };
    tryFocus();
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);

  function commit(text: string) {
    const store = useEditorStore.getState();
    store.setEditingNode(null);
    store.updateNodeLabel(id, text.trim());
  }

  const tint = color
    ? {
        backgroundColor: `color-mix(in oklab, ${color} 10%, transparent)`,
        borderColor: `color-mix(in oklab, ${color} 55%, transparent)`,
      }
    : undefined;
  const ring = remote?.color ?? (selected ? "var(--primary)" : null);

  return (
    <div
      data-frame
      title={remote ? `Selected by ${remote.name}` : undefined}
      className={cn(
        "relative size-full rounded-2xl border-[1.5px]",
        !color && "border-foreground/15 bg-foreground/[0.03]",
      )}
      style={{ ...tint, ...(ring ? { borderColor: ring, boxShadow: `0 0 0 1px ${ring}` } : null) }}
    >
      {EDGE_STRIPS.map((strip) => (
        <span key={strip} aria-hidden className={cn("pointer-events-auto absolute", strip)} />
      ))}
      <div
        className={cn(
          "pointer-events-auto absolute top-0 left-0 flex max-w-full items-center gap-1.5 rounded-tl-2xl rounded-br-lg px-3 py-1.5 text-sm font-medium text-foreground/75",
        )}
      >
        {locked && !readOnly && (
          <button
            type="button"
            data-node-chrome="lock"
            data-export-hide
            aria-label="Locked — click to unlock"
            title="Locked — click to unlock"
            className="nodrag nopan flex size-4 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              useEditorStore.getState().setLocked([id], false);
            }}
          >
            <Lock className="size-3" />
          </button>
        )}
        {isEditing ? (
          <EditableLabel
            ref={editableRef}
            initialText={label}
            placeholder="Frame"
            className="nodrag min-w-[6ch] cursor-text whitespace-pre-wrap outline-none"
            onCommit={commit}
            onReplaceSaved={(from, to) => replaceInSavedLabel(id, from, to)}
          />
        ) : (
          <span lang={myanmar.lang} className={cn("truncate", !label && "italic opacity-60", myanmar.className)}>
            {label || "Frame"}
          </span>
        )}
      </div>
      {selected &&
        !readOnly &&
        !locked &&
        CORNERS.map((position) => (
          <NodeResizeControl
            key={position}
            position={position}
            minWidth={FRAME_MIN_SIZE.width}
            minHeight={FRAME_MIN_SIZE.height}
            maxWidth={FRAME_MAX_SIDE}
            maxHeight={FRAME_MAX_SIDE}
            onResizeStart={() => useEditorStore.getState().commitBeforeDrag()}
            style={{
              width: 14,
              height: 14,
              zIndex: 20,
              opacity: 0,
              background: "transparent",
              border: "none",
              pointerEvents: "all",
            }}
          />
        ))}
    </div>
  );
}

export const FrameNode = memo(FrameNodeImpl);
