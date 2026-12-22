// Preload for the app window: the only bridge between the page and the desktop shell.
// Kept tiny on purpose (contextIsolation stays on, no Node in the page): it exposes
// a handful of functions on window.mindmapDesktop, typed in src/types/desktop.d.ts.
const { contextBridge, ipcRenderer } = require("electron");

let flushHandler = null;

// Menu bar commands the page acts on (electron/main.js sends them); anything else is
// dropped here. One listener: the page's DesktopMenuBridge. A command that arrives
// before it is listening (⌘N while the page is still starting up) is held and handed
// over when it subscribes, if it's recent.
const MENU_COMMANDS = new Set(["new-map", "shortcuts"]);
const HOLD_MENU_MS = 10_000;
let menuListener = null;
let heldMenu = null;

ipcRenderer.on("desktop:menu", (_event, command) => {
  if (!MENU_COMMANDS.has(command)) return;
  if (menuListener) menuListener(command);
  else heldMenu = { command, at: Date.now() };
});

// A newer Mindmap is out (3-2): the page shows it. Only the version comes this way —
// the download link stays in the main process. Held, like a menu command, until the
// page listens (the latest one only).
let updateListener = null;
let heldUpdate = null;

ipcRenderer.on("desktop:update", (_event, update) => {
  const version = update && typeof update.version === "string" ? update.version.slice(0, 20) : null;
  if (!version) return;
  if (updateListener) updateListener({ version });
  else heldUpdate = { version };
});

// The main process asks before quitting/closing the window. Always answer, even with
// no handler (e.g. on the dashboard) or if the save fails, so it never has to wait
// for its timeout.
ipcRenderer.on("desktop:flush", async (_event, requestId) => {
  try {
    if (flushHandler) await flushHandler();
  } catch {
    // The page's own save queue keeps whatever couldn't be sent.
  } finally {
    ipcRenderer.send("desktop:flushed", requestId);
  }
});

contextBridge.exposeInMainWorld("mindmapDesktop", {
  setFlushHandler(handler) {
    flushHandler = typeof handler === "function" ? handler : null;
  },
  onServerStatus(listener) {
    const wrapped = (_event, status) => listener(status);
    ipcRenderer.on("desktop:server-status", wrapped);
    return () => ipcRenderer.removeListener("desktop:server-status", wrapped);
  },
  // File ▸ New Map, Help ▸ Keyboard Shortcuts. Returns an unsubscribe.
  onMenuCommand(listener) {
    menuListener = listener;
    const held = heldMenu;
    heldMenu = null;
    if (held && Date.now() - held.at < HOLD_MENU_MS) {
      setTimeout(() => {
        if (menuListener === listener) listener(held.command);
      }, 0);
    }
    return () => {
      if (menuListener === listener) menuListener = null;
    };
  },
  // The open map has changes not saved yet: macOS shows the dot in the close button.
  setDocumentEdited(edited) {
    ipcRenderer.send("desktop:edited", edited === true);
  },
  // A newer version is out. Returns an unsubscribe.
  onUpdateAvailable(listener) {
    updateListener = listener;
    const held = heldUpdate;
    heldUpdate = null;
    if (held) {
      setTimeout(() => {
        if (updateListener === listener) listener(held);
      }, 0);
    }
    return () => {
      if (updateListener === listener) updateListener = null;
    };
  },
  // The update toast's buttons: open its download in the browser / don't offer it again.
  downloadUpdate() {
    ipcRenderer.send("desktop:update-download");
  },
  skipUpdate() {
    ipcRenderer.send("desktop:update-skip");
  },
});
