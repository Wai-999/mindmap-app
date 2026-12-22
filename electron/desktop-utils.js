// Pure helpers for electron/main.js — no Electron imports, so they can be unit tested
// (tests/unit/desktop-utils.test.ts loads this file with Node's require).

// IANA dynamic/private range. A stable per-install port keeps the app's origin
// (http://127.0.0.1:<port>) the same across launches, so localStorage — which holds
// the crash-recovery save queue and the theme choice — survives a relaunch.
const PORT_RANGE_START = 49152;
const PORT_RANGE_SIZE = 16000;

function pickInitialPort(randomInt) {
  return PORT_RANGE_START + randomInt(PORT_RANGE_SIZE);
}

function isValidPort(port) {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

/**
 * Decide which port to run on. Keeps config.port when it's free; otherwise falls
 * back to any free port and reports it so the caller can persist the new one.
 * deps: { isPortFree(port): Promise<boolean>, getFreePort(): Promise<number>, randomInt(n): number }
 */
async function resolvePort(savedPort, deps) {
  const preferred = isValidPort(savedPort) ? savedPort : pickInitialPort(deps.randomInt);
  if (await deps.isPortFree(preferred)) {
    return { port: preferred, changed: preferred !== savedPort };
  }
  const fallback = await deps.getFreePort();
  return { port: fallback, changed: true };
}

/** Folder-safe timestamp (Windows forbids ":" in file names). */
function backupStamp(date) {
  return date.toISOString().replace(/[:.]/g, "-");
}

const BACKUP_PREFIX = "launch-";

/** Which launch-backup folders to delete so only the newest `keep` remain. */
function backupsToDelete(names, keep = 5) {
  const backups = names.filter((n) => n.startsWith(BACKUP_PREFIX)).sort().reverse();
  return backups.slice(keep);
}

/**
 * Keep a saved window on a screen that still exists (monitors get unplugged) and at
 * a usable size. workAreas: [{x, y, width, height}]. Returns null to use defaults.
 */
function clampBounds(saved, workAreas, min = { width: 900, height: 600 }) {
  if (!saved || !Array.isArray(workAreas) || workAreas.length === 0) return null;
  const { x, y, width, height } = saved;
  if (![x, y, width, height].every(Number.isFinite)) return null;

  // The window's title bar must overlap some display, or it could never be dragged back.
  const area =
    workAreas.find(
      (a) => x + width > a.x + 40 && x < a.x + a.width - 40 && y >= a.y - 10 && y < a.y + a.height - 40,
    ) ?? null;
  if (!area) return null;

  const w = Math.min(Math.max(width, min.width), area.width);
  const h = Math.min(Math.max(height, min.height), area.height);
  const cx = Math.min(Math.max(x, area.x), area.x + area.width - w);
  const cy = Math.min(Math.max(y, area.y), area.y + area.height - h);
  return { x: Math.round(cx), y: Math.round(cy), width: Math.round(w), height: Math.round(h) };
}

/**
 * Where a navigation or window.open from the app window may go.
 *  - "allow":    same origin as the app's local server
 *  - "external": http(s)/mailto → open in the user's default browser/mail app
 *  - "deny":     anything else (file:, javascript:, custom schemes…)
 */
function classifyNavigation(rawUrl, appOrigin) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return "deny";
  }
  if (appOrigin && url.origin === appOrigin) return "allow";
  if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") return "external";
  return "deny";
}

/**
 * Crash-loop guard: may something happen again, given when it last happened?
 * Keeps only the times inside the window. Pure, so callers keep the list.
 * e.g. renderer reloads: at most 3 a minute; server restarts: at most 3 in 5 minutes.
 */
function allowAgain(times, now, windowMs, max) {
  const recent = (Array.isArray(times) ? times : []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return { allowed: false, times: recent };
  return { allowed: true, times: [...recent, now] };
}

/**
 * The right-click menu for text (2b-4): the usual Edit actions on a text box, Copy on
 * selected text, nothing anywhere else (the page shows its own menu there). `params`
 * is Electron's context-menu params; returns a Menu template, or null for no menu.
 * Roles do the work, so they act on whatever the page has focused, any language.
 */
function textMenuTemplate(params) {
  const flags = (params && params.editFlags) || {};
  if (params && params.isEditable) {
    return [
      { role: "undo", enabled: flags.canUndo !== false },
      { role: "redo", enabled: flags.canRedo !== false },
      { type: "separator" },
      { role: "cut", enabled: flags.canCut !== false },
      { role: "copy", enabled: flags.canCopy !== false },
      { role: "paste", enabled: flags.canPaste !== false },
      { type: "separator" },
      { role: "selectAll", enabled: flags.canSelectAll !== false },
    ];
  }
  if (params && typeof params.selectionText === "string" && params.selectionText.trim() !== "") {
    return [{ role: "copy", enabled: flags.canCopy !== false }];
  }
  return null;
}

/**
 * The app's menu bar (2b-17). Electron's own menus — Edit, View and Window — keep
 * every role they had (text boxes need Edit's Cut/Copy/Paste/Undo: on macOS those
 * keys only reach a text box through the menu); Mindmap adds File ▸ New Map,
 * the backup items and Help ▸ Keyboard Shortcuts. `actions` holds the click
 * handlers: newMap, backUpNow, showBackups, openDataFolder, keyboardShortcuts.
 */
function appMenuTemplate(platform, actions, { automaticUpdates = true } = {}) {
  const mac = platform === "darwin";
  return [
    ...(mac ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Map", accelerator: "CmdOrCtrl+N", click: actions.newMap },
        { type: "separator" },
        { label: "Back Up Now", click: actions.backUpNow },
        { label: "Show Backups", click: actions.showBackups },
        { label: "Open Data Folder", click: actions.openDataFolder },
        { type: "separator" },
        mac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        // The page undoes the canvas itself (⌘Z / Ctrl+Z, Ctrl+Y, ⇧⌘Z), and on Windows
        // and Linux a text box undoes by itself too, so there the menu only shows these
        // keys instead of catching them as well. (registerAccelerator is ignored on
        // macOS, where a text box needs the menu's Undo.)
        { role: "undo", registerAccelerator: false },
        { role: "redo", registerAccelerator: false },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        ...(mac
          ? [
              { role: "pasteAndMatchStyle" },
              { role: "delete" },
              { role: "selectAll" },
              { type: "separator" },
              { label: "Speech", submenu: [{ role: "startSpeaking" }, { role: "stopSpeaking" }] },
            ]
          : [{ role: "delete" }, { type: "separator" }, { role: "selectAll" }]),
      ],
    },
    { role: "viewMenu" },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Keyboard Shortcuts", click: actions.keyboardShortcuts },
        { type: "separator" },
        // 3-2: the update check — asked for now, and whether it happens by itself
        // once a day (the only switch for it: no settings screen).
        { label: "Check for Updates…", click: actions.checkForUpdates },
        {
          label: "Check for Updates Automatically",
          type: "checkbox",
          checked: automaticUpdates,
          click: (item) => actions.setAutomaticUpdates(item.checked),
        },
      ],
    },
  ];
}

/** True when an IPC message came from the app's own page (not another site in a frame). */
function isAppSender(senderUrl, appOrigin) {
  try {
    const origin = new URL(senderUrl).origin;
    return origin !== "null" && origin === appOrigin; // file: and data: pages have origin "null"
  } catch {
    return false;
  }
}

module.exports = {
  PORT_RANGE_START,
  PORT_RANGE_SIZE,
  pickInitialPort,
  resolvePort,
  backupStamp,
  backupsToDelete,
  clampBounds,
  classifyNavigation,
  allowAgain,
  textMenuTemplate,
  appMenuTemplate,
  isAppSender,
};
