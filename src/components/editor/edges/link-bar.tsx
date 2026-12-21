"use client";

import { useRef, useState } from "react";
import { Check, GitBranch, Minus, MoveHorizontal, MoveRight, Type, X } from "lucide-react";
import { toast } from "sonner";

import type { MindmapEdgeData } from "@/types/mindmap";
import { useEditorStore } from "@/store/editor-store";
import { removeLinkEdgeWithUndo } from "@/lib/mindmap/delete-with-undo";
import { arrowEnds, arrowPatch, edgeColor, LINK_STROKE, type ArrowEnds } from "@/lib/mindmap/edge-style";
import { NODE_SWATCHES } from "@/lib/mindmap/defaults";
import { linkBranchOptions } from "@/lib/mindmap/structure";
import { shortLabel } from "@/lib/mindmap/node-label";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// The bar a selected link shows (2b-1): colour, arrows, solid/dashed, label, make
// branch, remove. Each change is one undo step (updateLinkEdge).

const BTN =
  "flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function useIdeaName() {
  const nodes = useEditorStore((s) => s.nodes);
  return (id: string) => {
    const n = nodes.find((m) => m.id === id);
    return n ? shortLabel(n, 24) : "this idea";
  };
}

// The two ways a selected link can become a branch line (2a-9).
// Opened by a right-click on the link (`full`), it also offers the bar's other
// actions — label and remove — so the right-click menu is complete on its own (2b-4).
function MakeBranchMenu({
  edgeId,
  open,
  onOpenChange,
  full = false,
  hasLabel = false,
  onEditLabel,
}: {
  edgeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  full?: boolean;
  hasLabel?: boolean;
  onEditLabel?: () => void;
}) {
  const edges = useEditorStore((s) => s.edges);
  const convert = useEditorStore((s) => s.convertLinkToHierarchy);
  const name = useIdeaName();
  const options = linkBranchOptions(edges, edgeId);
  // "Add label" opens the label box on the next tick, once the menu has let go of
  // focus (while open it keeps focus inside itself and would pull the cursor straight
  // back out) — not after its fade-out, or the first letters typed would land on the
  // canvas. The closing menu then mustn't hand focus back to the Branch button.
  const editingLabel = useRef(false);

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-6 items-center gap-1 rounded-full px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Make branch"
          title="Make this connection a branch"
        >
          <GitBranch className="size-3" /> Branch
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="center"
        className="w-72"
        onCloseAutoFocus={(e) => {
          if (!editingLabel.current) return;
          editingLabel.current = false;
          e.preventDefault();
        }}
      >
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
        {full && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                editingLabel.current = true;
                setTimeout(() => onEditLabel?.(), 0);
              }}
            >
              <Type /> {hasLabel ? "Edit label" : "Add label"}
              <DropdownMenuShortcut>Enter</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => removeLinkEdgeWithUndo(edgeId)}>
              <X /> Remove connection
              <DropdownMenuShortcut>Del</DropdownMenuShortcut>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LinkColorButton({ edgeId, color }: { edgeId: string; color: string | undefined }) {
  const update = useEditorStore((s) => s.updateLinkEdge);
  const [open, setOpen] = useState(false);
  const current = color?.toLowerCase();
  const swatches: { hex: string | undefined; name: string }[] = [{ hex: undefined, name: "Gray (default)" }, ...NODE_SWATCHES];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={BTN} aria-label="Line color" title="Line color">
          <span className="size-3 rounded-full border border-black/10" style={{ background: color ?? LINK_STROKE }} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-auto p-2">
        <div role="radiogroup" aria-label="Line color" className="flex gap-1.5">
          {swatches.map((s) => {
            const checked = (s.hex ?? undefined) === current;
            return (
              <button
                key={s.name}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={s.name}
                title={s.name}
                className="flex size-6 items-center justify-center rounded-full border border-black/10 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ background: s.hex ?? LINK_STROKE }}
                onClick={() => {
                  update(edgeId, { colorOverride: s.hex });
                  setOpen(false);
                }}
              >
                {checked && <Check className="size-3.5" />}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const ARROW_ICON: Record<ArrowEnds, typeof Minus> = { none: Minus, end: MoveRight, start: MoveRight, both: MoveHorizontal };

function ArrowsMenu({ edgeId, ends, sourceName, targetName }: { edgeId: string; ends: ArrowEnds; sourceName: string; targetName: string }) {
  const update = useEditorStore((s) => s.updateLinkEdge);
  const Icon = ARROW_ICON[ends];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={BTN} aria-label="Arrows" title="Arrows">
          <Icon className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Arrows</DropdownMenuLabel>
        {/* The menu names the ideas: which end is "start" isn't visible on the canvas. */}
        <DropdownMenuRadioGroup value={ends} onValueChange={(v) => update(edgeId, arrowPatch(v as ArrowEnds))}>
          <DropdownMenuRadioItem value="none">No arrows</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="end">Points to “{targetName}”</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="start">Points to “{sourceName}”</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="both">Both ways</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LinkBar({
  edgeId,
  source,
  target,
  data,
  menuOpen,
  menuFromRightClick = false,
  onMenuOpenChange,
  onEditLabel,
}: {
  edgeId: string;
  source: string;
  target: string;
  data: MindmapEdgeData | undefined;
  menuOpen: boolean;
  menuFromRightClick?: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onEditLabel: () => void;
}) {
  const update = useEditorStore((s) => s.updateLinkEdge);
  const name = useIdeaName();
  // Unknown values from a newer build count as the default (dashed).
  const solid = data?.line === "solid";

  return (
    <div role="group" aria-label="Connection" className="flex items-center gap-0.5 rounded-full border bg-background p-0.5 shadow-elev-1">
      <LinkColorButton edgeId={edgeId} color={edgeColor(data?.colorOverride)} />
      <ArrowsMenu edgeId={edgeId} ends={arrowEnds(data)} sourceName={name(source)} targetName={name(target)} />
      <button
        type="button"
        className={cn(BTN, solid && "text-foreground")}
        aria-label="Solid line"
        aria-pressed={solid}
        title={solid ? "Make the line dashed" : "Make the line solid"}
        // Dashed is the default, so going back to it clears the field.
        onClick={() => update(edgeId, { line: solid ? undefined : "solid" })}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <line x1="1" y1="7" x2="13" y2="7" stroke="currentColor" strokeWidth="2" strokeDasharray={solid ? undefined : "3 2"} />
        </svg>
      </button>
      <button
        type="button"
        className={BTN}
        aria-label={data?.label ? "Edit label" : "Add label"}
        title={data?.label ? "Edit label (Enter)" : "Add label (Enter)"}
        onClick={onEditLabel}
      >
        <Type className="size-3.5" />
      </button>
      <MakeBranchMenu
        edgeId={edgeId}
        open={menuOpen}
        onOpenChange={onMenuOpenChange}
        full={menuFromRightClick}
        hasLabel={!!data?.label}
        onEditLabel={onEditLabel}
      />
      <button
        type="button"
        className={BTN}
        onClick={() => removeLinkEdgeWithUndo(edgeId)}
        aria-label="Remove connection"
        title="Remove connection"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
