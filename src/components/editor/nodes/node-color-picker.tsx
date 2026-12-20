"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, Palette } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { NODE_COLORS, NODE_SWATCHES, NOTE_COLORS, NOTE_SWATCHES } from "@/lib/mindmap/defaults";
import { readableTextColor } from "@/lib/mindmap/node-style";
import { useEditorStore } from "@/store/editor-store";
import { cn } from "@/lib/utils";

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp"]);

type Swatch = { hex: string; name: string };

// `bulk` recolors the entire current selection in one step (updateSelectedNodesColor)
// instead of a single node — used by the toolbar's multi-select section. In bulk mode
// there's no single "current color" to mark, so nothing is checked.
//
// Sticky notes get paper colours first (NOTE_SWATCHES); the 8 branch colours stay
// one click away under "More colours", so nothing a note could be before is lost.
// A note whose colour is in neither palette shows it as an extra "Current colour".
//
// A radiogroup with one Tab stop: Tab lands on the current colour (or the first),
// arrows move between swatches, Space/Enter/click applies. Arrows deliberately only
// move focus — applying on every arrow press would recolour the idea (and add an
// undo step) for each colour passed on the way.
export function NodeColorPicker({ nodeId, bulk = false }: { nodeId: string; bulk?: boolean }) {
  const currentColor = useEditorStore((s) => s.nodes.find((n) => n.id === nodeId)?.data.color);
  const forNotes = useEditorStore((s) => {
    const ids = bulk ? s.selectedNodeIds : [nodeId];
    return ids.length > 0 && ids.every((id) => s.nodes.find((n) => n.id === id)?.data.sticky);
  });
  const updateNodeColor = useEditorStore((s) => s.updateNodeColor);
  const updateSelectedNodesColor = useEditorStore((s) => s.updateSelectedNodesColor);
  const groupRef = useRef<HTMLDivElement>(null);

  const current = bulk ? undefined : currentColor?.toLowerCase();
  const inBranchPalette = !!current && (NODE_COLORS as readonly string[]).includes(current);
  const [showMore, setShowMore] = useState(forNotes && inBranchPalette);

  let rows: Swatch[][];
  if (!forNotes) {
    rows = [[...NODE_SWATCHES]];
  } else {
    const paper: Swatch[] = [...NOTE_SWATCHES];
    const custom = current && !inBranchPalette && !(NOTE_COLORS as readonly string[]).includes(current);
    if (custom) paper.push({ hex: current, name: "Current colour" });
    rows = showMore ? [paper, [...NODE_SWATCHES]] : [paper];
  }
  const flat = rows.flat();
  const checkedIndex = current ? flat.findIndex((s) => s.hex === current) : -1;
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;

  function apply(hex: string) {
    if (bulk) updateSelectedNodesColor(hex);
    else updateNodeColor(nodeId, hex);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = NEXT_KEYS.has(e.key) ? 1 : PREV_KEYS.has(e.key) ? -1 : 0;
    const home = e.key === "Home";
    const end = e.key === "End";
    if (!step && !home && !end) return;
    e.preventDefault();
    const radios = Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const at = radios.indexOf(document.activeElement as HTMLButtonElement);
    const n = radios.length;
    const next = home ? 0 : end ? n - 1 : ((((at < 0 ? tabStop : at) + step) % n) + n) % n;
    radios[next]?.focus();
  }

  let index = 0;
  return (
    // Each opening starts from the note's own colour: "More colours" opens by
    // itself only when that colour lives there.
    <Popover onOpenChange={(open) => open && setShowMore(forNotes && inBranchPalette)}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-full"
          aria-label={bulk ? "Change color of selected" : "Change color"}
          title={bulk ? "Change color of selected" : "Change color"}
        >
          <Palette className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="center">
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label={forNotes ? (bulk ? "Note color for the selected notes" : "Note color") : bulk ? "Color for the selected ideas" : "Color"}
          className="flex flex-col gap-1.5"
          onKeyDown={handleKeyDown}
        >
          {rows.map((row, r) => (
            <div key={r} className="flex gap-1.5">
              {row.map(({ hex, name }) => {
                const i = index++;
                const checked = i === checkedIndex;
                return (
                  <button
                    key={`${r}-${hex}`}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    aria-label={name}
                    title={name}
                    tabIndex={i === tabStop ? 0 : -1}
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full transition-transform hover:scale-110",
                      // Pale paper colours need an edge to show on a white popover.
                      forNotes && r === 0 && "border border-black/10",
                      "focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                      checked && "ring-foreground ring-offset-background ring-2 ring-offset-2",
                    )}
                    style={{ backgroundColor: hex }}
                    onClick={() => apply(hex)}
                  >
                    {checked && (
                      <Check
                        aria-hidden
                        className="size-3.5"
                        strokeWidth={3}
                        style={{ color: readableTextColor(hex) }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {forNotes && (
          <button
            type="button"
            aria-expanded={showMore}
            className="text-muted-foreground hover:text-foreground mt-2 flex items-center gap-1 text-xs"
            onClick={() => setShowMore((v) => !v)}
          >
            <ChevronDown className={cn("size-3.5 transition-transform", showMore && "rotate-180")} />
            {showMore ? "Fewer colours" : "More colours"}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
