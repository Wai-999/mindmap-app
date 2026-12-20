// Preload for the app window: the only bridge between the page and the desktop shell.
// Kept tiny on purpose (contextIsolation stays on, no Node in the page): it exposes
// exactly two things on window.mindmapDesktop, typed in src/types/desktop.d.ts.
const { contextBridge, ipcRenderer } = require("electron");

let flushHandler = null;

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
});
