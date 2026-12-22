"use client";

import { useMemo, useState } from "react";
import { Wrench, X } from "lucide-react";
import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import { findStructureProblems, normalizeForest, structureProblemCount } from "@/lib/mindmap/normalize-forest";
import type { MindmapContent } from "@/types/mindmap";

// A map that opens with branches out of shape — an idea with two parents, a branch
// looping back on itself, lines to ideas that are gone (old saves, collaborators) —
// says so here and offers a repair; nothing is changed without asking (2b-15). The
// tree helpers already stop at loops, so the map works meanwhile. Checked once, as
// the map opens (`content` is what the server sent); rendered with key={map id}.

// Maps whose banner was answered (repaired or "Not now") — so switching to the
// outline and back, which remounts the canvas, doesn't bring it back.
const answered = new Set<string>();

export function StructureRepairBanner({ mindmapId, content }: { mindmapId: string; content: MindmapContent }) {
  const problems = useMemo(
    () => structureProblemCount(findStructureProblems(content.nodes, content.edges)),
    [content],
  );
  const [hidden, setHidden] = useState(() => answered.has(mindmapId));
  const readOnly = useEditorStore((s) => s.readOnly);
  // Focus and connect mode use the same spot for their own (shorter-lived) banners.
  const busy = useEditorStore((s) => s.focusedNodeId !== null || s.connectFromId !== null);
  const replaceContent = useEditorStore((s) => s.replaceContent);

  if (problems === 0 || hidden || readOnly || busy) return null;

  function answer() {
    answered.add(mindmapId);
    setHidden(true);
  }

  function repair() {
    const { nodes, edges } = useEditorStore.getState();
    replaceContent(nodes, normalizeForest(nodes, edges).edges);
    answer();
    toast.success("Structure repaired — Undo puts it back as it was.");
  }

  return (
    <div
      role="status"
      className="bg-card absolute top-4 left-1/2 z-20 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-3 shadow-elev-3"
    >
      <Wrench className="text-primary size-3.5 shrink-0" />
      <span className="truncate text-sm">
        {problems === 1 ? "A line in this map doesn't fit its branches" : `${problems} lines in this map don't fit its branches`}
      </span>
      <button
        type="button"
        onClick={repair}
        title="Keeps every idea: a second parent's line, or one closing a loop, becomes a link line"
        className="bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
      >
        Repair structure
      </button>
      <button
        type="button"
        onClick={answer}
        className="hover:bg-accent flex size-6 shrink-0 items-center justify-center rounded-full"
        aria-label="Not now"
        title="Not now"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
