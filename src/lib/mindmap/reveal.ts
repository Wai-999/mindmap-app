// Where to centre the view so a set of ideas is visible — or null when at least one of
// them is already on screen (then the view stays put: no jumping around on every Undo).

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
): { x: number; y: number } | null {
  if (boxes.length === 0 || screen.width <= 0 || screen.height <= 0) return null;
  const left = -viewport.x / viewport.zoom;
  const top = -viewport.y / viewport.zoom;
  const right = left + screen.width / viewport.zoom;
  const bottom = top + screen.height / viewport.zoom;
  const visible = boxes.some((b) => b.x < right && b.x + b.width > left && b.y < bottom && b.y + b.height > top);
  if (visible) return null;
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.width));
  const maxY = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}
