"use client";

import { Shapes } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ShapeGrid } from "@/components/editor/toolbar/shape-grid";
import { toKnownShape } from "@/lib/mindmap/shapes";
import { useEditorStore } from "@/store/editor-store";

// The same 3×3 grid of filled shape tiles as Insert ▸ Shapes (see ShapeGrid).
export function NodeShapePicker({ nodeId }: { nodeId: string }) {
  const currentShape = useEditorStore((s) => toKnownShape(s.nodes.find((n) => n.id === nodeId)?.data.shape));
  const updateNodeShape = useEditorStore((s) => s.updateNodeShape);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="Change shape"
          title="Change shape"
        >
          <Shapes className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="center">
        <ShapeGrid
          value={currentShape}
          onSelect={(shape) => updateNodeShape(nodeId, shape === "rounded" ? undefined : shape)}
        />
      </PopoverContent>
    </Popover>
  );
}
