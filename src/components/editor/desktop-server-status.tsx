"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { retrySave } from "@/store/autosave";

const TOAST_ID = "desktop-server-status";

/**
 * Desktop app only: the local server stopped and electron/main.js is bringing it back
 * on the same address. Say so, and save anything still waiting once it's back.
 */
export function DesktopServerStatus() {
  useEffect(() => {
    return window.mindmapDesktop?.onServerStatus((status) => {
      if (status === "restarting") {
        toast.loading("Reconnecting…", { id: TOAST_ID });
      } else if (status === "ready") {
        toast.success("Reconnected", { id: TOAST_ID, duration: 2000 });
        void retrySave();
      } else {
        toast.error("Mindmap's local server stopped", { id: TOAST_ID });
      }
    });
  }, []);
  return null;
}
