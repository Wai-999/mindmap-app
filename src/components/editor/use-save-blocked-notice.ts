"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import type { SaveBlockedDetail } from "@/store/autosave";
import { exportToJson } from "@/lib/export/to-json";
import { downloadTextFile, slugifyFilename } from "@/lib/export/download";

/** Same file as Export ▸ JSON, built from what's on screen right now. */
export function downloadMapCopy() {
  const { title, nodes, edges } = useEditorStore.getState();
  downloadTextFile(`${slugifyFilename(title)}.json`, exportToJson(title, { nodes, edges }), "application/json");
}

// Explains a save the server refused outright (autosave.ts marks it "blocked" and
// stops retrying until the next edit), and offers a copy so nothing is lost.
export function useSaveBlockedNotice() {
  useEffect(() => {
    function handleBlocked(event: Event) {
      const { status } = (event as CustomEvent<SaveBlockedDetail>).detail;
      const reason =
        status === 413
          ? "This map is too large to save (the limit is 2 MB) — large pasted text or many notes can do this."
          : "The server couldn't accept this map's data.";
      toast.error("Your latest changes aren't saved", {
        id: "save-blocked",
        description: `${reason} Download a copy to keep them; your next edit will try saving again.`,
        action: { label: "Download a copy (JSON)", onClick: downloadMapCopy },
        duration: Infinity,
      });
    }
    window.addEventListener("mindmap:save-blocked", handleBlocked);
    return () => window.removeEventListener("mindmap:save-blocked", handleBlocked);
  }, []);
}
