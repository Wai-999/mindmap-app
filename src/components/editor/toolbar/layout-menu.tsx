"use client";

import { useReactFlow } from "@xyflow/react";
import { Network } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { computeSubtreeLayout, computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { getChildIds, getParentId } from "@/lib/mindmap/tree-utils";
import { computeRadialLayout } from "@/lib/mindmap/layout-radial";
import { collapseAllIds, expandAllIds } from "@/lib/mindmap/collapse-all";
import { setSnapToGrid, useSnapToGrid } from "@/components/editor/use-snap-to-grid";
import type { NodePositions } from "@/lib/mindmap/layout-tree";
import { motionMs } from "@/lib/motion";

/**
 * Expand all / Collapse all (2b-9) over the map, or the focused branch in focus mode.
 * Collapsing isn't an undo step anywhere, so the toast carries its own Undo: it puts
 * back exactly the ideas this changed.
 */
export function setAllCollapsedWithUndo(collapse: boolean) {
  const { nodes, edges, focusedNodeId, setCollapsed } = useEditorStore.getState();
  const ids = (collapse ? collapseAllIds : expandAllIds)(nodes, edges, focusedNodeId);
  const n = setCollapsed(ids, collapse);
  if (n === 0) return;
  toast(`${n} ${n === 1 ? "branch" : "branches"} ${collapse ? "collapsed" : "expanded"}`, {
    action: { label: "Undo", onClick: () => useEditorStore.getState().setCollapsed(ids, !collapse) },
  });
}

export function LayoutMenu() {
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const applyLayout = useEditorStore((s) => s.applyLayout);
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId);
  const focusedNodeId = useEditorStore((s) => s.focusedNodeId);
  const snapToGrid = useSnapToGrid();
  const { fitView } = useReactFlow();
  // A branch = a selected idea that's part of a tree (has a parent or children).
  const branchId =
    selectedNodeId && (getParentId(edges, selectedNodeId) || getChildIds(edges, selectedNodeId).length > 0)
      ? selectedNodeId
      : null;

  function runLayout(compute: () => NodePositions, mode: "LR" | "TB" | "radial") {
    applyLayout(compute(), mode);
    requestAnimationFrame(() => void fitView({ duration: motionMs(300), padding: 0.2 }));
  }

  // Local: no fitView (the user is looking at this branch) and no change to the
  // tree's remembered layout.
  function tidyBranch() {
    if (!branchId) return;
    applyLayout(computeSubtreeLayout(nodes, edges, branchId, computeRadialLayout));
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="Tidy layout"
          title="Tidy layout"
        >
          <Network className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="min-w-56">
        <DropdownMenuItem onClick={() => runLayout(() => computeTreeLayout(nodes, edges, "LR"), "LR")}>
          Tree — left to right
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => runLayout(() => computeTreeLayout(nodes, edges, "TB"), "TB")}>
          Tree — top to bottom
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => runLayout(() => computeTreeLayout(nodes, edges, "LR", { balanced: true }), "LR")}
        >
          Tree — balanced (both sides)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => runLayout(() => computeRadialLayout(nodes, edges), "radial")}>
          Radial
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!branchId} onClick={tidyBranch}>
          Tidy selected branch
        </DropdownMenuItem>
        {/* 2b-9: in focus mode these act on the focused branch only. */}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={expandAllIds(nodes, edges, focusedNodeId).length === 0}
          onClick={() => setAllCollapsedWithUndo(false)}
        >
          Expand all
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={collapseAllIds(nodes, edges, focusedNodeId).length === 0}
          onClick={() => setAllCollapsedWithUndo(true)}
        >
          Collapse all
        </DropdownMenuItem>
        {/* 2b-10: moved and resized ideas land on the dots — this device, every map. */}
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={snapToGrid} onCheckedChange={(on) => setSnapToGrid(on === true)}>
          Snap to grid
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
