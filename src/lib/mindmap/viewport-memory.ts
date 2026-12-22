// Each map opens where you left it on this device (2b-9). The view is kept in
// localStorage per map — not in the map, so another device (or a collaborator)
// keeps its own. If the remembered view no longer shows any idea (they moved,
// were deleted, or the window is a different size), the map is fitted instead.

/** The canvas's zoom limits — shared with the ReactFlow props in mindmap-canvas. */
export const CANVAS_MIN_ZOOM = 0.1;
export const CANVAS_MAX_ZOOM = 2;

export interface SavedView {
  x: number;
  y: number;
  zoom: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PREFIX = "mindmap:view:";

export function viewKey(mapId: string): string {
  return PREFIX + mapId;
}

/** A stored view, or null if it's missing, unreadable or outside the canvas's zoom. */
export function parseSavedView(raw: string | null): SavedView | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SavedView> | null;
    if (!v || typeof v !== "object") return null;
    const { x, y, zoom } = v;
    if (![x, y, zoom].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    if (zoom! < CANVAS_MIN_ZOOM || zoom! > CANVAS_MAX_ZOOM) return null;
    return { x: x!, y: y!, zoom: zoom! };
  } catch {
    return null;
  }
}

export function readSavedView(mapId: string): SavedView | null {
  try {
    return parseSavedView(localStorage.getItem(viewKey(mapId)));
  } catch {
    return null; // storage blocked
  }
}

export function saveView(mapId: string, view: SavedView): void {
  const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
  try {
    localStorage.setItem(
      viewKey(mapId),
      JSON.stringify({ x: round(view.x, 1), y: round(view.y, 1), zoom: round(view.zoom, 4) }),
    );
  } catch {
    // Full or blocked storage: the map just opens fitted next time.
  }
}

/** Whether `view`, on a pane this size, shows any part of any of these boxes (canvas units). */
export function viewShowsAny(view: SavedView, pane: { width: number; height: number }, boxes: Box[]): boolean {
  if (!(pane.width > 0 && pane.height > 0)) return false;
  const left = -view.x / view.zoom;
  const top = -view.y / view.zoom;
  const right = left + pane.width / view.zoom;
  const bottom = top + pane.height / view.zoom;
  return boxes.some((b) => b.x < right && b.x + b.width > left && b.y < bottom && b.y + b.height > top);
}
