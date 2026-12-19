// Where a keydown came from decides whether the canvas shortcuts may act on it.
// Without this, Delete pressed inside a menu, a dialog or the presentation overlay
// still reached the window listener and edited the (hidden) canvas underneath.

// Overlays that own their keys. [data-editor-chrome] marks this app's own floating
// controls (e.g. the per-node mini-toolbar) that shouldn't trigger canvas edits.
const OWNED_KEY_SURFACES = [
  "[role=dialog]",
  "[role=alertdialog]",
  "[role=menu]",
  "[role=listbox]",
  "[data-radix-popper-content-wrapper]",
  "[data-editor-chrome]",
].join(",");

function asElement(target: EventTarget | null): Element | null {
  return typeof Element !== "undefined" && target instanceof Element ? target : null;
}

/** True while an IME is composing (Burmese, CJK…): the keystroke belongs to the IME. */
export function isComposingKey(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

export function shouldIgnoreShortcut(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return true;
  if (isComposingKey(e)) return true;
  const el = asElement(e.target);
  if (el?.closest(OWNED_KEY_SURFACES)) return true;
  if (typeof document !== "undefined" && document.querySelector('[aria-modal="true"]')) return true;
  return false;
}

/**
 * Canvas-scoped keys (Tab/Enter/Delete/arrows/F2/Cmd+D) only act when focus is on
 * the page itself or inside the React Flow canvas — never on a focused toolbar
 * button, input, or menu item, where those keys already mean something else.
 */
export function isCanvasScope(target: EventTarget | null): boolean {
  const el = asElement(target);
  // Events dispatched on window/document (no element target) count as page-level.
  if (!el) return true;
  if (typeof document !== "undefined" && (el === document.body || el === document.documentElement)) return true;
  return el.closest(".react-flow") !== null;
}

/**
 * Layout-independent letter for a shortcut. On a Myanmar (or any non-Latin)
 * keyboard layout, Cmd+Z reports e.key "ယ" — but e.code is still "KeyZ".
 */
export function keyOf(e: KeyboardEvent): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  const match = /^Key([A-Z])$/.exec(e.code ?? "");
  return match ? match[1].toLowerCase() : e.key.toLowerCase();
}

/** "?" on any layout (Shift + the physical "/" key). */
export function isHelpKey(e: KeyboardEvent): boolean {
  return e.key === "?" || (e.shiftKey && e.code === "Slash");
}
