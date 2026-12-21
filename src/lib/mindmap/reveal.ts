// Where to centre the view so a set of ideas is visible — or null when at least one of
// them is already fully on screen (then the view stays put: no jumping around on every
// Undo). `cover.right` is screen pixels hidden behind a panel on the right edge (the
// details panel), `cover.top` behind a bar along the top (Find): an idea under either
// is not on screen, and the glide centres in the part of the canvas that is left.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function revealCenter(
  boxes: Box[],
  viewport: { x: number; y: number; zoom: number },
  screen: { width: number; height: number },
  cover: { right?: number; top?: number } = {},
): { x: number; y: number } | null {
  const coveredRight = Math.min(Math.max(cover.right ?? 0, 0), screen.width);
  const coveredTop = Math.min(Math.max(cover.top ?? 0, 0), screen.height);
  if (boxes.length === 0 || screen.width - coveredRight <= 0 || screen.height - coveredTop <= 0) return null;
  const left = -viewport.x / viewport.zoom;
  const top = (coveredTop - viewport.y) / viewport.zoom;
  const right = left + (screen.width - coveredRight) / viewport.zoom;
  const bottom = (screen.height - viewport.y) / viewport.zoom;
  const visible = boxes.some((b) => b.x >= left && b.x + b.width <= right && b.y >= top && b.y + b.height <= bottom);
  if (visible) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  // setCenter puts this point mid-canvas; shifting it by half of what's covered lands
  // the ideas mid-way across the uncovered part instead.
  return {
    x: (minX + maxX) / 2 + coveredRight / 2 / viewport.zoom,
    y: (minY + maxY) / 2 - coveredTop / 2 / viewport.zoom,
  };
}
