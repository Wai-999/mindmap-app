"use client";

import { useEffect, useState } from "react";
import { ALargeSmall, AlignCenter, AlignLeft, AlignRight, Bold, Minus, Plus } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useEditorStore } from "@/store/editor-store";
import {
  alignPatch,
  boldPatch,
  clampFontSize,
  effectiveFontSize,
  labelAlign,
  labelBold,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  type LabelAlign,
} from "@/lib/mindmap/node-style";
import { modKeyLabel } from "@/components/editor/keyboard/use-clipboard";
import { cn } from "@/lib/utils";

const ALIGNS: Array<{ value: LabelAlign; label: string; Icon: typeof AlignLeft }> = [
  { value: "left", label: "Align left", Icon: AlignLeft },
  { value: "center", label: "Align center", Icon: AlignCenter },
  { value: "right", label: "Align right", Icon: AlignRight },
];

const STEP = 2;

/**
 * The px size this node's label is drawn at right now. The renderer publishes it
 * as `data-label-px` (it alone knows a polygon's measured fit); before that exists
 * — or outside a canvas — the shared rule (effectiveFontSize) gives the same
 * number for every other kind.
 */
function useDrawnFontPx(nodeId: string, fallback: number): number {
  const [published, setPublished] = useState<number | undefined>(undefined);
  useEffect(() => {
    const wrapper = document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`);
    if (!wrapper) {
      setPublished(undefined);
      return;
    }
    const read = () => {
      const px = Number(wrapper.querySelector("[data-label-px]")?.getAttribute("data-label-px"));
      setPublished(px > 0 ? px : undefined);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(wrapper, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-label-px"] });
    return () => observer.disconnect();
  }, [nodeId]);
  return published ?? fallback;
}

// "Aa" shows the size you see: "18" once set, "Auto · 32" while the node sizes its
// own text. − / + step from that size (the first + on a 40px auto label gives 42),
// and a typed size is taken as-is within 10–160.
// Below the size: Bold and alignment for the whole label (2b-7), each one undo step.
export function NodeTextSizePicker({ nodeId }: { nodeId: string }) {
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === nodeId));
  const updateNodeStyle = useEditorStore((s) => s.updateNodeStyle);
  const explicit = node?.data.fontSize;
  const drawn = useDrawnFontPx(nodeId, node ? effectiveFontSize(node) : 14);
  const current = explicit ?? Math.round(drawn);
  const display = explicit != null ? `${explicit}` : `Auto · ${current}`;
  const [draft, setDraft] = useState(String(current));
  useEffect(() => setDraft(String(current)), [current]);

  function set(px: number) {
    updateNodeStyle(nodeId, { fontSize: clampFontSize(px) });
  }

  function commitDraft() {
    const typed = Number.parseFloat(draft);
    if (Number.isFinite(typed)) set(typed);
    else setDraft(String(current));
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-8 gap-1 rounded-full px-2 text-xs font-medium tabular-nums"
          aria-label={`Text size: ${display}`}
          title="Text size, bold and alignment"
        >
          <ALargeSmall className="size-4" />
          <span className="whitespace-nowrap">{display}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-2" align="center">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => set(current - STEP)}
            disabled={current <= MIN_FONT_SIZE}
            aria-label="Decrease text size"
          >
            <Minus className="size-3.5" />
          </Button>
          <input
            type="number"
            inputMode="numeric"
            min={MIN_FONT_SIZE}
            max={MAX_FONT_SIZE}
            step={1}
            value={draft}
            aria-label="Text size in pixels"
            className="border-input focus-visible:ring-ring w-14 rounded-md border bg-transparent px-1.5 py-1 text-center text-xs tabular-nums outline-none focus-visible:ring-2"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitDraft();
              }
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            onClick={() => set(current + STEP)}
            disabled={current >= MAX_FONT_SIZE}
            aria-label="Increase text size"
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
        {node && (
          <div className="mt-1 flex items-center justify-center gap-0.5 border-t pt-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-8", labelBold(node.data) && PRESSED)}
              aria-pressed={labelBold(node.data)}
              aria-label="Bold"
              title={`Bold (${modKeyLabel()}B)`}
              onClick={() => updateNodeStyle(nodeId, boldPatch(node.data))}
            >
              <Bold className="size-3.5" />
            </Button>
            <div className="bg-border mx-0.5 h-5 w-px" aria-hidden />
            {ALIGNS.map(({ value, label, Icon }) => {
              const on = labelAlign(node.data) === value;
              return (
                <Button
                  key={value}
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn("size-8", on && PRESSED)}
                  aria-pressed={on}
                  aria-label={label}
                  title={label}
                  onClick={() => updateNodeStyle(nodeId, alignPatch(node.data, value))}
                >
                  <Icon className="size-3.5" />
                </Button>
              );
            })}
          </div>
        )}
        {explicit != null && (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground mt-1 w-full text-center text-xs"
            onClick={() => updateNodeStyle(nodeId, { fontSize: undefined })}
          >
            Reset to auto
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

const PRESSED = "bg-accent text-accent-foreground";
