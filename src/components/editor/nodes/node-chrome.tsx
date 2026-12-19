"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { Position } from "@xyflow/react";
import { ChevronRight, Info, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

// The per-node controls that float around a card: the "+" on each side, the (i)
// details button and the collapse chevron. They used to be stacked ad hoc per node
// kind — (i) sat exactly on the top-right corner, over the invisible resize handle;
// the chevron was always on the right, even for a left branch; idea cards had no
// directional "+" at all. Laid out together here so they never overlap each other
// or the corner resize zones:
//
//   chevron   on the edge midpoint of the knot side (where the branch lines leave)
//   "+"       36px out from each edge (its 24px circle spans 12–36px), or 44px out on
//             the knot side so it clears the chevron
//   (i)       straddling the top border (the bottom one when the knot is on top), 16px
//             in from the right — clear of the 12px corner resize zones, and of the
//             label, which a button fully inside a 44px card would cover

export type AddDirection = "up" | "down" | "left" | "right";

export const ALL_DIRECTIONS: readonly AddDirection[] = ["up", "down", "left", "right"];

export function directionOfPosition(position: Position): AddDirection {
  switch (position) {
    case Position.Top:
      return "up";
    case Position.Bottom:
      return "down";
    case Position.Left:
      return "left";
    default:
      return "right";
  }
}

const ADD_LABEL: Record<AddDirection, string> = {
  up: "Add idea above",
  down: "Add idea below",
  left: "Add idea to the left",
  right: "Add idea to the right",
};

const ADD_POSITION: Record<AddDirection, { normal: string; beyondKnot: string }> = {
  up: { normal: "-top-9 left-1/2 -translate-x-1/2", beyondKnot: "-top-11 left-1/2 -translate-x-1/2" },
  down: { normal: "-bottom-9 left-1/2 -translate-x-1/2", beyondKnot: "-bottom-11 left-1/2 -translate-x-1/2" },
  left: { normal: "top-1/2 -left-9 -translate-y-1/2", beyondKnot: "top-1/2 -left-11 -translate-y-1/2" },
  right: { normal: "top-1/2 -right-9 -translate-y-1/2", beyondKnot: "top-1/2 -right-11 -translate-y-1/2" },
};

const KNOT_POSITION: Record<AddDirection, string> = {
  up: "-top-3 left-1/2 -translate-x-1/2",
  down: "-bottom-3 left-1/2 -translate-x-1/2",
  left: "top-1/2 -left-3 -translate-y-1/2",
  right: "top-1/2 -right-3 -translate-y-1/2",
};

// The chevron points back toward the node — the way the branch folds into it.
const CHEVRON_ROTATION: Record<AddDirection, string> = {
  up: "rotate-90",
  down: "-rotate-90",
  left: "",
  right: "rotate-180",
};

const CIRCLE =
  "nodrag nopan absolute z-30 flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:text-foreground";
// Touch: an invisible 40px target around the 24px circle.
const COARSE_HIT_AREA = "pointer-coarse:before:absolute pointer-coarse:before:-inset-2 pointer-coarse:before:content-['']";

export function SideAddButtons({
  directions,
  knot,
  dimmed,
  onAdd,
}: {
  directions: readonly AddDirection[];
  /** The side the collapse chevron sits on — that side's "+" moves out past it. */
  knot: AddDirection | null;
  /** Hover preview (60%) rather than the selected node's full-strength controls. */
  dimmed: boolean;
  onAdd: (direction: AddDirection) => void;
}) {
  return (
    <>
      {directions.map((direction) => (
        <button
          key={direction}
          type="button"
          data-node-chrome="add"
          aria-label={ADD_LABEL[direction]}
          className={cn(
            CIRCLE,
            COARSE_HIT_AREA,
            direction === knot ? ADD_POSITION[direction].beyondKnot : ADD_POSITION[direction].normal,
            dimmed && "opacity-60 hover:opacity-100",
          )}
          onClick={(e) => {
            e.stopPropagation();
            onAdd(direction);
          }}
        >
          <Plus className="size-3.5" />
        </button>
      ))}
    </>
  );
}

export function InfoButton({
  visible,
  atBottom,
  onOpen,
}: {
  visible: boolean;
  /** Moves (i) to the bottom-right when the chevron's knot is on the top edge. */
  atBottom: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      data-node-chrome="info"
      aria-label="Open details"
      className={cn(
        "nodrag nopan absolute right-4 z-30 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-opacity hover:text-foreground focus-visible:opacity-100",
        atBottom ? "-bottom-2.5" : "-top-2.5",
        visible ? "opacity-100" : "opacity-0 group-hover:opacity-100",
      )}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <Info className="size-3" />
    </button>
  );
}

export function CollapseToggle({
  side,
  collapsed,
  hiddenCount,
  onToggle,
}: {
  side: AddDirection;
  collapsed: boolean;
  hiddenCount: number;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-node-chrome="collapse"
      data-knot={side}
      aria-label={collapsed ? "Expand branch" : "Collapse branch"}
      className={cn(CIRCLE, "transition-colors", KNOT_POSITION[side], collapsed && "border-primary text-primary")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {collapsed ? (
        <span className="text-[10px] font-semibold">{hiddenCount}</span>
      ) : (
        <ChevronRight className={cn("size-3.5", CHEVRON_ROTATION[side])} />
      )}
    </button>
  );
}

// ── Hover: at most ONE node shows the hover preview at a time ────────────────────
// A tiny external store rather than per-node state, so entering a neighbour hands the
// preview over at once instead of two nodes showing it during the leave grace period.

let hoveredNodeId: string | null = null;
const hoverListeners = new Set<() => void>();
let leaveTimer: ReturnType<typeof setTimeout> | undefined;

function setHovered(id: string | null) {
  if (hoveredNodeId === id) return;
  hoveredNodeId = id;
  for (const listener of hoverListeners) listener();
}

function subscribeHover(listener: () => void) {
  hoverListeners.add(listener);
  return () => hoverListeners.delete(listener);
}

// Long enough to cross the 12px gap between a card's edge and its "+" (which is
// inside the node's DOM, so reaching it re-enters the node).
const LEAVE_GRACE_MS = 200;

export function useNodeHover(id: string) {
  const hovered = useSyncExternalStore(
    subscribeHover,
    () => hoveredNodeId === id,
    () => false,
  );
  const idRef = useRef(id);
  idRef.current = id;

  const onPointerEnter = useCallback(() => {
    clearTimeout(leaveTimer);
    setHovered(idRef.current);
  }, []);
  const onPointerLeave = useCallback(() => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      if (hoveredNodeId === idRef.current) setHovered(null);
    }, LEAVE_GRACE_MS);
  }, []);

  // A node removed while hovered must not leave the preview "stuck" on its id.
  useEffect(
    () => () => {
      if (hoveredNodeId === idRef.current) setHovered(null);
    },
    [],
  );

  return { hovered, hoverProps: { onPointerEnter, onPointerLeave } };
}
