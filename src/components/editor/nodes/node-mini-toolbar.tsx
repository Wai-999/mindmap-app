"use client";

import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { NodeToolbar, Position, useConnection, useStore as useFlowStore } from "@xyflow/react";
import { Focus, GitBranch, Info, Link2, MoreHorizontal, Plus, Shrink, Spline, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import { deleteNodeWithUndo, deleteNodesOnlyWithUndo } from "@/lib/mindmap/delete-with-undo";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { NODE_SWATCHES } from "@/lib/mindmap/defaults";
import { canFitToText } from "@/lib/mindmap/node-style";
import { DRAGGING_Z } from "@/lib/mindmap/dim";
import { NodeColorPicker } from "@/components/editor/nodes/node-color-picker";
import { NodeShapePicker } from "@/components/editor/nodes/node-shape-picker";
import { NodeTextSizePicker } from "@/components/editor/nodes/node-text-size-picker";
import { NodeIconPicker } from "@/components/editor/nodes/node-icon-picker";
import {
  miniToolbarVisible,
  nodeKind,
  toolbarItemsFor,
  type MoreItem,
  type ToolbarItem,
} from "@/components/editor/nodes/mini-toolbar-items";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

// Above every idea (stackedZ keeps them within ±2,000,001), under a dragged one.
const FRAME_PILL_Z = DRAGGING_Z - 1;

// The pill floats this far from the idea (screen px). It grows with zoom past 100%
// because the idea's own "+" buttons (36–44 canvas px out) grow with it.
const BASE_OFFSET = 48;
// Roughly the pill's own height, plus a margin, for deciding when it would leave
// the canvas and should flip to the other side.
const PILL_ROOM = 52;
// The dock sits over the bottom of the canvas.
const DOCK_ROOM = 80;
// About half the widest pill (a card's), for keeping it inside the canvas sideways.
const HALF_PILL = 130;

/**
 * Freeform-style floating mini-toolbar (W1.14): the selected idea's own tools,
 * right next to it — above it, or below a sticky note — at the same size at any
 * zoom. Rendered once, inside <ReactFlow> (NodeToolbar portals it into the canvas
 * layer), rather than in every node: one subscription instead of hundreds, and no
 * node handler ever sees its clicks.
 *
 * Keyboard: Alt+F10 moves focus into it (the usual "go to toolbar" key), ←/→ move
 * between its buttons, Esc goes back to the idea.
 */
export function SelectionMiniToolbar() {
  const readOnly = useEditorStore((s) => s.readOnly);
  const nodeId = useEditorStore((s) => (s.selectedNodeIds.length === 1 ? s.selectedNodeIds[0] : null));
  const selectedCount = useEditorStore((s) => s.selectedNodeIds.length);
  const data = useEditorStore((s) => (nodeId ? s.nodes.find((n) => n.id === nodeId)?.data : undefined));
  const dragging = useFlowStore((s) => (nodeId ? !!s.nodeLookup.get(nodeId)?.dragging : false));
  // Not on the canvas (inside a collapsed branch, or filtered out) counts as hidden.
  const hidden = useFlowStore((s) => (nodeId ? !s.nodeLookup.get(nodeId) || !!s.nodeLookup.get(nodeId)?.hidden : true));
  // Dragging out a connection, or in connect mode (2b-2) picking what to link to.
  const dragConnecting = useConnection((c) => c.inProgress);
  const connectMode = useEditorStore((s) => !!s.connectFromId);
  const connecting = dragConnecting || connectMode;
  const zoom = useFlowStore((s) => s.transform[2]);
  // Where the idea is on screen, to keep the pill on the canvas.
  const screenTop = useFlowStore((s) => {
    const n = nodeId ? s.nodeLookup.get(nodeId) : undefined;
    return n ? n.internals.positionAbsolute.y * s.transform[2] + s.transform[1] : 0;
  });
  const screenBottom = useFlowStore((s) => {
    const n = nodeId ? s.nodeLookup.get(nodeId) : undefined;
    return n ? (n.internals.positionAbsolute.y + (n.measured.height ?? 0)) * s.transform[2] + s.transform[1] : 0;
  });
  const screenCenterX = useFlowStore((s) => {
    const n = nodeId ? s.nodeLookup.get(nodeId) : undefined;
    return n ? (n.internals.positionAbsolute.x + (n.measured.width ?? 0) / 2) * s.transform[2] + s.transform[0] : 0;
  });
  const paneHeight = useFlowStore((s) => s.height);
  const paneWidth = useFlowStore((s) => s.width);

  const visible =
    !!nodeId && !!data && miniToolbarVisible({ readOnly, selectedCount, dragging, connecting, hidden });

  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.altKey && e.key === "F10") {
        e.preventDefault();
        barRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  if (!visible || !nodeId || !data) return null;

  const kind = nodeKind(data);
  const { items, more } = toolbarItemsFor(kind);
  const offset = Math.max(BASE_OFFSET, Math.round(BASE_OFFSET * zoom));
  let position = kind === "sticky" ? Position.Bottom : Position.Top;
  if (position === Position.Top && screenTop - offset - PILL_ROOM < 0) position = Position.Bottom;
  else if (position === Position.Bottom && screenBottom + offset + PILL_ROOM > paneHeight - DOCK_ROOM) {
    position = Position.Top;
  }
  // Centred unless that would push it off the side of the canvas: then it lines up
  // with the idea's own edge instead.
  const align =
    screenCenterX - HALF_PILL < 8 ? "start" : screenCenterX + HALF_PILL > paneWidth - 8 ? "end" : "center";

  // A mouse press on the pill shouldn't take focus from the canvas or from a label
  // being typed (same as the dock's buttons). Only for presses on the pill itself:
  // React also bubbles presses inside its (portalled) popovers up to here.
  function keepFocus(e: MouseEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.target as Node)) e.preventDefault();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(e.target as Node)) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === "ArrowRight") next = (at + 1) % buttons.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + buttons.length) % buttons.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = buttons.length - 1;
    else if (e.key === "Escape") {
      e.preventDefault();
      document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId!)}"]`)?.focus();
      return;
    }
    if (next < 0) return;
    e.preventDefault();
    buttons[next]?.focus();
  }

  return (
    <NodeToolbar
      nodeId={nodeId}
      isVisible
      position={position}
      offset={offset}
      align={align}
      className="nodrag nopan nowheel"
      // NodeToolbar stacks itself just above its node: for a frame (3-3), drawn far
      // below everything, that would be under the canvas itself, out of reach. A
      // frame's pill goes above every idea instead (still under an idea being dragged).
      style={kind === "frame" ? { zIndex: FRAME_PILL_Z } : undefined}
    >
      <div
        ref={barRef}
        role="toolbar"
        aria-label="Idea tools"
        aria-orientation="horizontal"
        data-editor-chrome="mini-toolbar"
        className="bg-card text-card-foreground flex items-center gap-0.5 rounded-full border p-1 shadow-elev-2"
        onMouseDown={keepFocus}
        onKeyDown={handleKeyDown}
      >
        {items.map((item) => (
          <ToolbarItemView key={item} item={item} nodeId={nodeId} />
        ))}
        <div className="bg-border mx-0.5 h-5 w-px" aria-hidden />
        <MoreMenu nodeId={nodeId} more={more} lineColor={data.color} />
      </div>
    </NodeToolbar>
  );
}

function ToolbarItemView({ item, nodeId }: { item: ToolbarItem; nodeId: string }) {
  const setInspectorNode = useEditorStore((s) => s.setInspectorNode);
  switch (item) {
    case "color":
      return <NodeColorPicker nodeId={nodeId} />;
    case "textColor":
      return <NodeColorPicker nodeId={nodeId} target="text" />;
    case "lineColor":
      return <NodeColorPicker nodeId={nodeId} target="line" />;
    case "textSize":
      return <NodeTextSizePicker nodeId={nodeId} />;
    case "shape":
      return <NodeShapePicker nodeId={nodeId} />;
    case "icon":
      return <NodeIconPicker nodeId={nodeId} />;
    case "details":
      return (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="Details"
          title="Details"
          onClick={() => setInspectorNode(nodeId)}
        >
          <Info className="size-4" />
        </Button>
      );
  }
}

// Shown only after a click, so reading the platform here can't mismatch the server render.
const isApplePlatform = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

function MoreMenu({ nodeId, more, lineColor }: { nodeId: string; more: MoreItem[]; lineColor?: string }) {
  const addChildNode = useEditorStore((s) => s.addChildNode);
  const addSiblingNode = useEditorStore((s) => s.addSiblingNode);
  const setFocusedNode = useEditorStore((s) => s.setFocusedNode);
  const setInspectorNode = useEditorStore((s) => s.setInspectorNode);
  const updateNodeStyle = useEditorStore((s) => s.updateNodeStyle);
  const hasChildren = useEditorStore((s) => s.edges.some((e) => e.source === nodeId && isHierarchyEdge(e)));
  const hasParent = useEditorStore((s) => s.edges.some((e) => e.target === nodeId && isHierarchyEdge(e)));
  const detachFromParent = useEditorStore((s) => s.detachFromParent);
  const canFit = useEditorStore((s) => {
    const n = s.nodes.find((x) => x.id === nodeId);
    return !!n && canFitToText(n);
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="More actions"
          title="More actions"
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      {/* Not back to the "…" button on close: a new child or sibling takes focus
          for typing, and canvas keys should work again after anything else. */}
      <DropdownMenuContent align="end" className="w-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
        {more.map((item) => {
          switch (item) {
            case "lineColor":
              return (
                <DropdownMenuSub key={item}>
                  <DropdownMenuSubTrigger>
                    <Spline /> Line color
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={lineColor?.toLowerCase()}
                      onValueChange={(color) => updateNodeStyle(nodeId, { color })}
                    >
                      {NODE_SWATCHES.map(({ hex, name }) => (
                        <DropdownMenuRadioItem key={hex} value={hex}>
                          <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: hex }} />
                          {name}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              );
            case "addChild":
              return (
                <DropdownMenuItem key={item} onSelect={() => addChildNode(nodeId)}>
                  <Plus /> Add child
                  <DropdownMenuShortcut className="pl-4">Tab</DropdownMenuShortcut>
                </DropdownMenuItem>
              );
            case "addSibling":
              return (
                <DropdownMenuItem key={item} onSelect={() => addSiblingNode(nodeId)}>
                  <GitBranch /> Add sibling
                  <DropdownMenuShortcut className="pl-4">Enter</DropdownMenuShortcut>
                </DropdownMenuItem>
              );
            case "connect":
              return (
                <DropdownMenuItem key={item} onSelect={() => useEditorStore.getState().startConnecting(nodeId)}>
                  <Link2 /> Connect to…
                  <DropdownMenuShortcut className="pl-4">L</DropdownMenuShortcut>
                </DropdownMenuItem>
              );
            case "focus":
              return (
                <DropdownMenuItem key={item} onSelect={() => setFocusedNode(nodeId)}>
                  <Focus /> Focus on branch
                </DropdownMenuItem>
              );
            case "detach":
              // A primary idea has nothing to detach from.
              return (
                hasParent && (
                  <DropdownMenuItem
                    key={item}
                    onSelect={() => {
                      if (detachFromParent(nodeId))
                        toast("Detached — it's a main idea now", {
                          action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
                        });
                    }}
                  >
                    <Unlink /> Detach from parent
                  </DropdownMenuItem>
                )
              );
            case "fitToText":
              return (
                canFit && (
                  <DropdownMenuItem key={item} onSelect={() => useEditorStore.getState().fitNodeToText(nodeId)}>
                    <Shrink /> Fit to text
                  </DropdownMenuItem>
                )
              );
            case "details":
              return (
                <DropdownMenuItem key={item} onSelect={() => setInspectorNode(nodeId)}>
                  <Info /> Details
                </DropdownMenuItem>
              );
            case "delete":
              return [
                <DropdownMenuSeparator key="sep" />,
                <DropdownMenuItem key={item} variant="destructive" onSelect={() => deleteNodeWithUndo(nodeId)}>
                  <Trash2 /> Delete
                  <DropdownMenuShortcut className="pl-4">Del</DropdownMenuShortcut>
                </DropdownMenuItem>,
                // Only differs from Delete when something hangs off the idea.
                hasChildren && (
                  <DropdownMenuItem key="deleteOnly" variant="destructive" onSelect={() => deleteNodesOnlyWithUndo([nodeId])}>
                    <Trash2 /> Delete, keep its ideas
                    <DropdownMenuShortcut className="pl-4">{isApplePlatform() ? "⌘Del" : "Ctrl+Del"}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                ),
              ];
          }
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
