"use client";

import { Fragment } from "react";
import type { LucideIcon } from "lucide-react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import { getHiddenIds } from "@/lib/mindmap/tree-utils";
import { MIN_TO_ALIGN, MIN_TO_DISTRIBUTE } from "@/lib/mindmap/arrange";

// Arrange (2b-10): with two or more ideas selected, line them up or space them out.
// Shown in the dock beside the other selection tools, and in the selection's
// right-click menu; each choice is one undo step.

export interface ArrangeAction {
  label: string;
  icon: LucideIcon;
  /** How many showing, selected ideas it needs. */
  needs: number;
  run: () => void;
}

const store = () => useEditorStore.getState();

/** In menu order; each inner list is one group. */
export const ARRANGE_GROUPS: ArrangeAction[][] = [
  [
    { label: "Align left", icon: AlignStartVertical, needs: MIN_TO_ALIGN, run: () => store().alignSelected("left") },
    { label: "Align center", icon: AlignCenterVertical, needs: MIN_TO_ALIGN, run: () => store().alignSelected("center") },
    { label: "Align right", icon: AlignEndVertical, needs: MIN_TO_ALIGN, run: () => store().alignSelected("right") },
  ],
  [
    { label: "Align top", icon: AlignStartHorizontal, needs: MIN_TO_ALIGN, run: () => store().alignSelected("top") },
    { label: "Align middle", icon: AlignCenterHorizontal, needs: MIN_TO_ALIGN, run: () => store().alignSelected("middle") },
    { label: "Align bottom", icon: AlignEndHorizontal, needs: MIN_TO_ALIGN, run: () => store().alignSelected("bottom") },
  ],
  [
    {
      label: "Distribute horizontally",
      icon: AlignHorizontalSpaceAround,
      needs: MIN_TO_DISTRIBUTE,
      run: () => store().distributeSelected("horizontal"),
    },
    {
      label: "Distribute vertically",
      icon: AlignVerticalSpaceAround,
      needs: MIN_TO_DISTRIBUTE,
      run: () => store().distributeSelected("vertical"),
    },
  ],
];

/** Selected ideas that are showing — the ones Arrange moves. Use only inside an open menu. */
export function useShowingSelectedCount(): number {
  return useEditorStore((s) => {
    const hidden = getHiddenIds(s.nodes, s.edges);
    return s.selectedNodeIds.filter((id) => !hidden.has(id)).length;
  });
}

export function ArrangeMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label="Arrange"
          title="Arrange"
        >
          <AlignStartVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      {/* Keyboard focus goes back to the canvas's selection, not this button. */}
      <DropdownMenuContent align="center" className="min-w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
        <ArrangeItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Its own component so the count is only worked out while the menu is open.
function ArrangeItems() {
  const count = useShowingSelectedCount();
  return ARRANGE_GROUPS.map((group, i) => (
    <Fragment key={i}>
      {i > 0 && <DropdownMenuSeparator />}
      <DropdownMenuGroup>
        {group.map(({ label, icon: Icon, needs, run }) => (
          <DropdownMenuItem key={label} disabled={count < needs} onSelect={run}>
            <Icon /> {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </Fragment>
  ));
}
