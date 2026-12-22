import type { MindmapNode } from "@/types/mindmap";
import { getNodeSize } from "@/lib/mindmap/node-size";

// Frames (3-3, C12-v1): a titled, tinted region drawn behind ideas, to group part of a
// map. A frame is an ordinary mindmapNode with `data.frame` — so an older build keeps
// it and draws a large card — sized by its own width/height, its title in `label`, its
// tint in `color`. It's never part of the tree: no parent, no children, no lines.
//
// What's "in" a frame is decided by where things are, not stored: an idea whose
// middle lies inside it, or another frame lying wholly inside it (with what's in
// that). Moving an idea in or out needs no bookkeeping, and an idea added inside a
// frame — Tab, Enter, paste, a collaborator's — belongs to it at once.

/** Room around the ideas a new frame is drawn around. */
export const FRAME_PAD = 32;
/** Extra room above them, for the frame's title. */
export const FRAME_TITLE_SPACE = 36;
export const FRAME_DEFAULT_SIZE = { width: 480, height: 320 };
export const FRAME_MIN_SIZE = { width: 160, height: 96 };
// The most a map stores for a width or height (mindmapNodeSchema) — a frame can't be
// resized past it, or the map would no longer save.
export const FRAME_MAX_SIDE = 10_000;

export function isFrame(node: Pick<MindmapNode, "data"> | null | undefined): boolean {
  return node?.data.frame === true;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function boxOf(node: MindmapNode): Box {
  return { x: node.position.x, y: node.position.y, ...getNodeSize(node) };
}

/** A frame's box around ideas that take up `bounds`: room on every side, and for the title. */
export function frameAround(bounds: Box): Box {
  return {
    x: bounds.x - FRAME_PAD,
    y: bounds.y - FRAME_PAD - FRAME_TITLE_SPACE,
    width: bounds.width + FRAME_PAD * 2,
    height: bounds.height + FRAME_PAD * 2 + FRAME_TITLE_SPACE,
  };
}

function holdsPoint(frame: Box, x: number, y: number): boolean {
  return x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height;
}

function holdsBox(frame: Box, box: Box): boolean {
  return holdsPoint(frame, box.x, box.y) && holdsPoint(frame, box.x + box.width, box.y + box.height);
}

/**
 * What rides along when the frames among `draggedIds` are dragged: every idea whose
 * middle is inside one of them, and every frame wholly inside one. Never anything
 * being dragged already (React Flow moves those).
 */
export function frameContents(nodes: MindmapNode[], draggedIds: string[]): string[] {
  const dragged = new Set(draggedIds);
  const frames = nodes.filter((n) => dragged.has(n.id) && isFrame(n)).map(boxOf);
  if (frames.length === 0) return [];
  const out: string[] = [];
  for (const n of nodes) {
    if (dragged.has(n.id)) continue;
    const box = boxOf(n);
    const carried = isFrame(n)
      ? frames.some((f) => holdsBox(f, box))
      : frames.some((f) => holdsPoint(f, box.x + box.width / 2, box.y + box.height / 2));
    if (carried) out.push(n.id);
  }
  return out;
}

// Frames are drawn under every idea and every line — ideas stack within ±2,000,001
// (stackedZ in dim.ts) and lines at 0 — and a bigger frame under a smaller one, so a
// frame inside a frame always shows. Bring to front / Send to back don't apply.
export const FRAME_Z = -3_000_000;

export function frameZ(width: number, height: number, selected: boolean): number {
  const side = Math.min(FRAME_MAX_SIDE, Math.round(Math.sqrt(Math.max(0, width) * Math.max(0, height))));
  return FRAME_Z + (FRAME_MAX_SIDE - side) * 2 + (selected ? 1 : 0);
}
