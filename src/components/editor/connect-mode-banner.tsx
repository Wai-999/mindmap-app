"use client";

import { Link2, X } from "lucide-react";

import { useEditorStore } from "@/store/editor-store";
import { useFindStore } from "@/store/find-store";
import { shortLabel } from "@/lib/mindmap/node-label";
import { cn } from "@/lib/utils";

// Connect mode (2b-2) says what a click will do, and always offers a way out
// (Escape and L also cancel — see use-keyboard-shortcuts). Sits under the focus
// banner when both show, and under the find bar where the canvas is narrow.
export function ConnectModeBanner() {
  const from = useEditorStore((s) => (s.connectFromId ? s.nodes.find((n) => n.id === s.connectFromId) : undefined));
  const focusing = useEditorStore((s) => !!s.focusedNodeId);
  const cancel = useEditorStore((s) => s.cancelConnecting);
  const findOpen = useFindStore((f) => f.open);

  if (!from) return null;

  return (
    <div
      role="status"
      className={cn(
        "bg-card absolute left-1/2 z-20 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-3 shadow-elev-3",
        // Under the focus banner, and on a narrow canvas under the find bar too.
        focusing ? (findOpen ? "top-16 max-xl:top-28" : "top-16") : findOpen ? "top-4 max-xl:top-16" : "top-4",
      )}
    >
      <Link2 className="text-primary size-3.5 shrink-0" />
      <span className="truncate text-sm">
        Click an idea to connect “{shortLabel(from, 32)}” — or empty space for a new one
      </span>
      <button
        type="button"
        onClick={cancel}
        className="hover:bg-accent flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
        aria-label="Cancel connecting"
      >
        <X className="size-3" />
        Cancel
      </button>
    </div>
  );
}
