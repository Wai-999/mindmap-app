"use client";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { SHAPE_META, SHAPE_POINTS } from "@/lib/mindmap/shapes";
import { cn } from "@/lib/utils";
import type { NodeShape } from "@/types/mindmap";

/** A filled, 28px picture of a shape (in a 0–100 box, like the node renderer's). */
export function ShapePreview({ shape, className }: { shape: NodeShape; className?: string }) {
  let body;
  switch (shape) {
    case "rounded":
      body = <rect x={4} y={18} width={92} height={64} rx={16} />;
      break;
    case "rectangle":
      body = <rect x={4} y={18} width={92} height={64} />;
      break;
    case "pill":
      body = <rect x={4} y={26} width={92} height={48} rx={24} />;
      break;
    case "ellipse":
      body = <circle cx={50} cy={50} r={44} />;
      break;
    default:
      body = <polygon points={SHAPE_POINTS[shape]} />;
  }
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={cn("size-7 fill-current", className)}>
      {body}
    </svg>
  );
}

const TILE =
  "flex size-10 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground";

/**
 * The 3×3 shape grid, shared by Insert ▸ Shapes (`menu`: tiles are menu items, so
 * arrow keys, type-ahead and close-on-pick come from the dropdown) and the Change
 * shape popover (tiles are toggle buttons, the current shape pressed).
 */
export function ShapeGrid({
  value,
  onSelect,
  menu = false,
}: {
  value?: NodeShape;
  onSelect: (shape: NodeShape) => void;
  menu?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-1" data-shape-grid>
      {SHAPE_META.map(({ value: shape, label }) =>
        menu ? (
          <DropdownMenuItem
            key={shape}
            aria-label={label}
            title={label}
            className={cn(TILE, "p-0 focus:text-foreground")}
            onSelect={() => onSelect(shape)}
          >
            <ShapePreview shape={shape} />
          </DropdownMenuItem>
        ) : (
          <button
            key={shape}
            type="button"
            aria-label={label}
            aria-pressed={value === shape}
            title={label}
            className={cn(TILE, value === shape && "bg-accent text-foreground ring-foreground ring-1")}
            onClick={() => onSelect(shape)}
          >
            <ShapePreview shape={shape} />
          </button>
        ),
      )}
    </div>
  );
}
