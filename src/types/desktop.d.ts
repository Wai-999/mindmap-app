// The small bridge the desktop app's preload script (electron/preload.js) exposes.
// Absent in a normal browser, so every use is optional: `window.mindmapDesktop?.…`.
export {};

export type DesktopServerStatus = "restarting" | "ready" | "failed";
export type DesktopMenuCommand = "new-map" | "shortcuts";
export interface DesktopUpdate {
  version: string;
}

declare global {
  interface Window {
    mindmapDesktop?: {
      /** Called (and awaited, up to a few seconds) before the window closes or the app quits. */
      setFlushHandler: (handler: (() => Promise<void>) | null) => void;
      /** The local server stopped and is being restarted on the same address. Returns an unsubscribe. */
      onServerStatus: (listener: (status: DesktopServerStatus) => void) => () => void;
      /** File ▸ New Map / Help ▸ Keyboard Shortcuts from the menu bar. Returns an unsubscribe. Absent in older builds. */
      onMenuCommand?: (listener: (command: DesktopMenuCommand) => void) => () => void;
      /** Unsaved changes in the open map (the macOS close button's dot). Absent in older builds. */
      setDocumentEdited?: (edited: boolean) => void;
      /** A newer Mindmap is out (3-2). Returns an unsubscribe. Absent in older builds. */
      onUpdateAvailable?: (listener: (update: DesktopUpdate) => void) => () => void;
      /** Opens the newer version's download in the browser. */
      downloadUpdate?: () => void;
      /** Don't offer this version again. */
      skipUpdate?: () => void;
    };
  }
}
