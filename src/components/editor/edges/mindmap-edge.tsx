"use client";

import { useEffect, useState } from "react";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, useInternalNode, type EdgeProps } from "@xyflow/react";
import { GitBranch, X } from "lucide-react";
import { toast } from "sonner";

import type { MindmapEdge as MindmapEdgeType } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { getFloatingEdgeParams, type Rect } from "@/lib/mindmap/floating-edge";
import { getTreeLayoutModes, resolveHierarchyEdgeParams } from "@/lib/mindmap/edge-docking";
import { getFocusedSubtree } from "@/lib/mindmap/focus";
import { removeLinkEdgeWithUndo } from "@/lib/mindmap/delete-with-undo";
import { branchStrokeColor } from "@/lib/mindmap/color";
import { linkBranchOptions } from "@/lib/mindmap/structure";
import { shortLabel } from "@/lib/mindmap/node-label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Right-clicking a link (mindmap-canvas) opens its "Make branch" menu.
export const OPEN_LINK_MENU_EVENT = "mindmap:open-link-menu";

// The two ways a selected link can become a branch line (2a-9).
function MakeBranchMenu({ edgeId, open, onOpenChange }: { edgeId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const edges = useEditorStore((s) => s.edges);
  const nodes = useEditorStore((s) => s.nodes);
  const convert = useEditorStore((s) => s.convertLinkToHierarchy);
  const name = (id: string) => {
    const n = nodes.find((m) => m.id === id);
    return n ? shortLabel(n, 24) : "this idea";
  };
  const options = linkBranchOptions(edges, edgeId);

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          aria-label="Make branch"
          title="Make this connection a branch"
        >
          <GitBranch className="size-3" /> Branch
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Make a branch</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem
            key={o.parentId}
            disabled={!o.allowed}
            title={o.allowed ? undefined : "It's already above it in this branch"}
            onSelect={() => {
              if (convert(edgeId, o.parentId, { move: o.move })) {
                toast(`“${name(o.childId)}” is now under “${name(o.parentId)}”`, {
                  action: { label: "Undo", onClick: () => useEditorStore.getState().undo() },
                });
              }
            }}
          >
            {o.move ? "Move " : ""}“{name(o.childId)}” under “{name(o.parentId)}”
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MindmapEdge({
  id,
  source,
  target,
  data,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
}: EdgeProps<MindmapEdgeType>) {
  const isLink = data?.kind === "link";
  const readOnly = useEditorStore((s) => s.readOnly);
  const isSelected = useEditorStore((s) => s.selectedEdgeId === id);
  // Parent's colour, or the child's under a pastel note (see branchStrokeColor).
  const color = useEditorStore((s) =>
    branchStrokeColor(
      s.nodes.find((n) => n.id === source)?.data,
      s.nodes.find((n) => n.id === target)?.data,
    ),
  );
  // Dims in focus mode when either endpoint is outside the focused subtree. The
  // selector returns a plain boolean, so this edge only re-renders when its dim state
  // actually flips (getFocusedSubtree is cached per edges-array, so it's cheap).
  const dimmed = useEditorStore((s) => {
    const set = getFocusedSubtree(s.edges, s.focusedNodeId);
    return set ? !(set.has(source) && set.has(target)) : false;
  });
  // Every edge floats between (at most) 4 fixed docking points per node — each end
  // sits at the midpoint of whichever side of its node faces the other node, so the
  // connection rotates between those points as either end moves, instead of staying
  // pinned to whichever side handle the drag happened to touch (or, for a hierarchy
  // edge, to a fixed right/left pair that only looks right when the child happens to
  // sit to the parent's right). Tree/radial layout only ever computes node
  // *positions*, never anchor sides, so applying this to hierarchy edges too doesn't
  // affect layout — only how the line reaches wherever the node actually ended up,
  // including after being dragged anywhere by hand. Sibling edges leaving the same
  // source toward the same side automatically share one exit point this way, with no
  // extra bookkeeping needed (see floating-edge.ts).
  // Hierarchy edges dock by their tree's layout (one knot per side — see
  // edge-docking.ts); free-form link edges keep the dominant-side rule above. A
  // primitive selector, so an edge re-renders only if its tree's mode actually flips.
  const treeMode = useEditorStore((s) =>
    isLink ? null : (getTreeLayoutModes(s.nodes, s.edges).get(source) ?? "LR"),
  );
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!isLink) return;
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) setMenuOpen(true);
    };
    window.addEventListener(OPEN_LINK_MENU_EVENT, open);
    return () => window.removeEventListener(OPEN_LINK_MENU_EVENT, open);
  }, [id, isLink]);
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  let pathParams = { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition };
  if (sourceNode && targetNode) {
    const sourceRect: Rect = {
      x: sourceNode.internals.positionAbsolute.x,
      y: sourceNode.internals.positionAbsolute.y,
      width: sourceNode.measured.width ?? 0,
      height: sourceNode.measured.height ?? 0,
    };
    const targetRect: Rect = {
      x: targetNode.internals.positionAbsolute.x,
      y: targetNode.internals.positionAbsolute.y,
      width: targetNode.measured.width ?? 0,
      height: targetNode.measured.height ?? 0,
    };
    const params = treeMode
      ? resolveHierarchyEdgeParams(sourceRect, targetRect, treeMode)
      : getFloatingEdgeParams(sourceRect, targetRect);
    pathParams = {
      sourceX: params.sx,
      sourceY: params.sy,
      sourcePosition: params.sourcePosition,
      targetX: params.tx,
      targetY: params.ty,
      targetPosition: params.targetPosition,
    };
  }

  const [edgePath, labelX, labelY] = getBezierPath(pathParams);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          opacity: dimmed ? 0.12 : undefined,
          ...(isLink
            ? {
                stroke: isSelected ? "var(--primary)" : "var(--muted-foreground)",
                strokeWidth: isSelected ? 2.5 : 2,
                strokeDasharray: "6 4",
                cursor: "pointer",
              }
            : { stroke: color, strokeWidth: 2.5 }),
        }}
      />
      {/* Delete only surfaces once a link is clicked, instead of every link
          permanently showing its own × — several crossing or nearby connections
          used to stack their buttons on top of each other; only one edge can ever
          be selected at a time, so this can't happen anymore. Hidden while dimmed in
          focus mode. */}
      {isLink && (isSelected || menuOpen) && !readOnly && !dimmed && (
        <EdgeLabelRenderer>
          {/* Its menu is portalled, but React still bubbles the menu's clicks up here
              and on into the edge's own click (which would re-select this link and
              drop the selection a menu action just made) — so they stop here. */}
          <div
            className="nodrag nopan absolute flex items-center rounded-full border bg-background shadow-elev-1"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
          >
            <MakeBranchMenu edgeId={id} open={menuOpen} onOpenChange={setMenuOpen} />
            <button
              type="button"
              className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
              onClick={() => removeLinkEdgeWithUndo(id)}
              aria-label="Remove connection"
            >
              <X className="size-3" />
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
