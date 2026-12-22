"use client";

import { useEffect } from "react";
import { toast } from "sonner";

const UPDATE_TOAST_ID = "desktop-update";

/**
 * The desktop app's update notice (3-2; electron/update-check.js decides when): a toast
 * "Mindmap x.y.z is available" with Download and "Skip this version", which stays
 * until one is chosen or it's closed. Renders nothing, and in a browser does nothing.
 */
export function DesktopUpdateNotice() {
  useEffect(() => {
    const bridge = window.mindmapDesktop;
    if (!bridge?.onUpdateAvailable) return;
    return bridge.onUpdateAvailable(({ version }) => {
      toast(`Mindmap ${version} is available`, {
        id: UPDATE_TOAST_ID,
        description: "Install it as before — your mind maps stay as they are.",
        duration: Infinity,
        closeButton: true,
        action: { label: "Download", onClick: () => bridge.downloadUpdate?.() },
        cancel: { label: "Skip this version", onClick: () => bridge.skipUpdate?.() },
      });
    });
  }, []);
  return null;
}
