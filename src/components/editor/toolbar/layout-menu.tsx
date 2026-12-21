"use client";

import { useReactFlow } from "@xyflow/react";
import { Network } from "lucide-react";

import {
  DropdownMenu,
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
import type { NodePositions } from "@/lib/mindmap/layout-tree";

export function LayoutMenu() {
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const applyLayout = useEditorStore((s) => s.applyLayout);
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId);
  const { fitView } = useReactFlow();
  // A branch = a selected idea that's part of a tree (has a parent or children).
  const branchId =
    selectedNodeId && (getParentId(edges, selectedNodeId) || getChildIds(edges, selectedNodeId).length > 0)
      ? selectedNodeId
      : null;

  function runLayout(compute: () => NodePositions, mode: "LR" | "TB" | "radial") {
    applyLayout(compute(), mode);
    requestAnimationFrame(() => void fitView({ duration: 300, padding: 0.2 }));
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
