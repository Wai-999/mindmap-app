"use client";

import { useRef } from "react";
import { Check, Palette } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { NODE_SWATCHES } from "@/lib/mindmap/defaults";
import { readableTextColor } from "@/lib/mindmap/node-style";
import { useEditorStore } from "@/store/editor-store";
import { cn } from "@/lib/utils";

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp"]);

// `bulk` recolors the entire current selection in one step (updateSelectedNodesColor)
// instead of a single node — used by the toolbar's multi-select section. In bulk mode
// there's no single "current color" to mark, so nothing is checked.
//
// A radiogroup with one Tab stop: Tab lands on the current colour (or the first),
// arrows move between swatches, Space/Enter/click applies. Arrows deliberately only
// move focus — applying on every arrow press would recolour the idea (and add an
// undo step) for each colour passed on the way.
export function NodeColorPicker({ nodeId, bulk = false }: { nodeId: string; bulk?: boolean }) {
  const currentColor = useEditorStore((s) => s.nodes.find((n) => n.id === nodeId)?.data.color);
  const updateNodeColor = useEditorStore((s) => s.updateNodeColor);
  const updateSelectedNodesColor = useEditorStore((s) => s.updateSelectedNodesColor);
  const groupRef = useRef<HTMLDivElement>(null);

  const checkedIndex = bulk ? -1 : NODE_SWATCHES.findIndex((s) => s.hex === currentColor);
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = NEXT_KEYS.has(e.key) ? 1 : PREV_KEYS.has(e.key) ? -1 : 0;
    const home = e.key === "Home";
    const end = e.key === "End";
    if (!step && !home && !end) return;
    e.preventDefault();
    const radios = Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const at = radios.indexOf(document.activeElement as HTMLButtonElement);
    const n = radios.length;
    const next = home ? 0 : end ? n - 1 : (((at < 0 ? tabStop : at) + step) % n + n) % n;
    radios[next]?.focus();
  }

  return (
    <Popover>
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
          aria-label={bulk ? "Color for the selected ideas" : "Color"}
          className="flex gap-1.5"
          onKeyDown={handleKeyDown}
        >
          {NODE_SWATCHES.map(({ hex, name }, i) => {
            const checked = i === checkedIndex;
            return (
              <button
                key={hex}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={name}
                title={name}
                tabIndex={i === tabStop ? 0 : -1}
                className={cn(
                  "flex size-6 items-center justify-center rounded-full transition-transform hover:scale-110",
                  "focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                  checked && "ring-foreground ring-offset-background ring-2 ring-offset-2",
                )}
                style={{ backgroundColor: hex }}
                onClick={() => (bulk ? updateSelectedNodesColor(hex) : updateNodeColor(nodeId, hex))}
              >
                {checked && (
                  <Check aria-hidden className="size-3.5" strokeWidth={3} style={{ color: readableTextColor(hex) }} />
                )}
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
