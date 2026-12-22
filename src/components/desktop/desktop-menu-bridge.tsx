"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { OPEN_SHORTCUTS_EVENT } from "@/components/editor/keyboard/shortcut-events";
import type { DesktopMenuCommand } from "@/types/desktop";

// Loaded only in the desktop app, the first time it's needed.
const KeyboardShortcutsDialog = dynamic(
  () => import("@/components/editor/toolbar/keyboard-shortcuts-dialog").then((m) => m.KeyboardShortcutsDialog),
  { ssr: false },
);

/**
 * The desktop app's menu bar commands that happen in the page (2b-17; see
 * electron/preload.js). Renders nothing in a browser.
 *  - File ▸ New Map: saves the open map first, then opens a new blank one.
 *  - Help ▸ Keyboard Shortcuts: the open map's own list if there is one, else this one.
 */
export function DesktopMenuBridge() {
  const router = useRouter();
  const [desktop, setDesktop] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const creating = useRef(false);

  useEffect(() => {
    const bridge = window.mindmapDesktop;
    if (!bridge?.onMenuCommand) return;
    setDesktop(true);

    async function newMap() {
      if (creating.current) return; // a second ⌘N while the first is on its way
      creating.current = true;
      try {
        // Loaded here, not at the top: outside the editor there's nothing to save, and
        // every page shouldn't carry the editor's code.
        const { flushNow } = await import("@/store/autosave");
        await flushNow();
        const res = await fetch("/api/mindmaps", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) throw new Error(`Create failed (${res.status})`);
        const { id } = (await res.json()) as { id: string };
        router.push(`/mindmap/${id}`);
      } catch {
        toast.error("Couldn't create the map. Please try again.");
      } finally {
        creating.current = false;
      }
    }

    return bridge.onMenuCommand((command: DesktopMenuCommand) => {
      if (command === "new-map") void newMap();
      if (command === "shortcuts") {
        // An open map's dialog takes the event and cancels it; otherwise open ours.
        const taken = !window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT, { cancelable: true }));
        if (!taken) setShortcutsOpen(true);
      }
    });
  }, [router]);

  if (!desktop) return null;
  return (
    <KeyboardShortcutsDialog
      open={shortcutsOpen}
      onOpenChange={setShortcutsOpen}
      showTrigger={false}
      openOnShortcutEvent={false}
    />
  );
}
