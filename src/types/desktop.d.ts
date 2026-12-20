// The small bridge the desktop app's preload script (electron/preload.js) exposes.
// Absent in a normal browser, so every use is optional: `window.mindmapDesktop?.…`.
export {};

export type DesktopServerStatus = "restarting" | "ready" | "failed";

declare global {
  interface Window {
    mindmapDesktop?: {
      /** Called (and awaited, up to a few seconds) before the window closes or the app quits. */
      setFlushHandler: (handler: (() => Promise<void>) | null) => void;
      /** The local server stopped and is being restarted on the same address. Returns an unsubscribe. */
      onServerStatus: (listener: (status: DesktopServerStatus) => void) => () => void;
    };
  }
}
