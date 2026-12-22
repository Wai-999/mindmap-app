// Preload for the app window: the only bridge between the page and the desktop shell.
// Kept tiny on purpose (contextIsolation stays on, no Node in the page): it exposes
// exactly four functions on window.mindmapDesktop, typed in src/types/desktop.d.ts.
const { contextBridge, ipcRenderer } = require("electron");

let flushHandler = null;

// Menu bar commands the page acts on (electron/main.js sends them); anything else is
// dropped here.
const MENU_COMMANDS = new Set(["new-map", "shortcuts"]);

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
    const wrapped = (_event, command) => {
      if (MENU_COMMANDS.has(command)) listener(command);
    };
    ipcRenderer.on("desktop:menu", wrapped);
    return () => ipcRenderer.removeListener("desktop:menu", wrapped);
  },
  // The open map has changes not saved yet: macOS shows the dot in the close button.
  setDocumentEdited(edited) {
    ipcRenderer.send("desktop:edited", edited === true);
  },
});
