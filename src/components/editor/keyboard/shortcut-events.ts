/**
 * Fired by "?" on the canvas and by the desktop app's Help ▸ Keyboard Shortcuts.
 * KeyboardShortcutsDialog listens, opens itself and cancels the event, so a sender
 * can tell whether a dialog took it. Its own module, so pages outside the editor
 * can use it without loading the editor's keyboard code.
 */
export const OPEN_SHORTCUTS_EVENT = "mindmap:open-shortcuts";
