import { getViewportForBounds, type Rect } from "@xyflow/react";
import { toJpeg, toPng, toSvg } from "html-to-image";

// ── A picture of the whole map, taken off-screen (2b-14) ───────────────────────────
// The old exports called fitView() on the live canvas, waited, and photographed it:
// the user's view jumped, and a dark-theme map exported dark. Now nothing on screen
// moves. The map's content is measured from the DOM, a copy of the canvas is made
// off-screen in the light theme, and that copy is drawn with a transform that frames
// the content. Exports and dashboard thumbnails share this one path.

export type CaptureFormat = "png" | "jpeg" | "svg";

export interface CaptureOptions {
  format: CaptureFormat;
  /** Fit the map into this box (thumbnails). Without it the map is drawn at its own size. */
  fit?: { width: number; height: number };
  /** Device pixels per CSS pixel for PNG/JPEG. Default 2 (sharp on retina, and in print). */
  pixelRatio?: number;
  /** JPEG quality, 0–1. */
  quality?: number;
  /**
   * Draws the picture another, quicker way (the thumbnail's sketch of a big map, 2b-19),
   * from the live viewport and its light-theme copy; null → drawn in full as usual.
   */
  quickDraw?: (live: HTMLElement, copy: HTMLElement, plan: CapturePlan) => string | null;
}

export interface Capture {
  dataUrl: string;
  /** The picture's size in CSS pixels. */
  width: number;
  height: number;
  /** 1 normally; below 1 when a very big map had to be drawn smaller than its own size. */
  scale: number;
}

/** Room around the content when the map is drawn at its own size. */
export const EXPORT_PADDING = 40;
// Browsers refuse (or silently blank) canvases past these. 16384 is Chromium's and
// Firefox's side limit and html-to-image's own; the area cap (6000 × 6000) keeps the
// canvas to about 144 MB of RGBA instead of gigabytes.
export const MAX_CANVAS_SIDE = 16384;
export const MAX_CANVAS_PIXELS = 36_000_000;

/** On an element that is editing chrome, not part of the map: left out of every picture. */
export const EXPORT_HIDE_ATTR = "data-export-hide";
/** The off-screen copy wears this: light-theme colours whatever the app's theme (globals.css). */
export const EXPORT_LIGHT_CLASS = "mm-export-light";

// Chrome React Flow draws inside the viewport, plus the drop ring a drag shows.
const CHROME_SELECTOR = ".react-flow__resize-control, .react-flow__nodesselection, [data-drop-ring]";

export function keepInExport(node: Node): boolean {
  if (!(node instanceof Element)) return true;
  return !node.hasAttribute(EXPORT_HIDE_ATTR) && !node.matches(CHROME_SELECTOR);
}

const TRANSLATE = /translate\(\s*(-?[\d.]+(?:e[-+]?\d+)?)px\s*,\s*(-?[\d.]+(?:e[-+]?\d+)?)px\s*\)/i;

/** The flow position React Flow puts on a node: `transform: translate(Xpx, Ypx)`. */
export function parseTranslate(transform: string): { x: number; y: number } | null {
  const match = TRANSLATE.exec(transform);
  return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.width);
    bottom = Math.max(bottom, r.y + r.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Everything drawn on the map, in flow coordinates: every idea React Flow rendered
 * (folded-away ideas aren't rendered, so they don't count) and every branch or link
 * line, since a link can bow out past the ideas it joins.
 */
export function contentBounds(viewport: HTMLElement): Rect | null {
  const rects: Rect[] = [];
  for (const el of viewport.querySelectorAll<HTMLElement>(".react-flow__node")) {
    const at = parseTranslate(el.style.transform);
    if (at) rects.push({ ...at, width: el.offsetWidth, height: el.offsetHeight });
  }
  for (const path of viewport.querySelectorAll<SVGGraphicsElement>(".react-flow__edge-path")) {
    try {
      const box = path.getBBox();
      if (box.width > 0 || box.height > 0) rects.push({ x: box.x, y: box.y, width: box.width, height: box.height });
    } catch {
      // A path that isn't laid out (display:none) has no box; nor, in some DOMs, a getBBox.
    }
  }
  return unionRects(rects);
}

export interface CapturePlan {
  width: number;
  height: number;
  /** The transform that puts the content into the picture. */
  x: number;
  y: number;
  zoom: number;
  pixelRatio: number;
  scale: number;
}

/**
 * Room around a fitted picture, as React Flow counts it (0.2 = the box is 1.2× the
 * content): about 8% a side, so a thumbnail's ideas sit clear of its card's edges and
 * of the card's menu button.
 */
export const FIT_PADDING = 0.2;

export function planCapture(bounds: Rect, options: Pick<CaptureOptions, "format" | "fit" | "pixelRatio">): CapturePlan {
  if (options.fit) {
    const { width, height } = options.fit;
    // Never enlarged past its own size: a two-idea map stays small in its thumbnail.
    const view = getViewportForBounds(bounds, width, height, 0.02, 1, FIT_PADDING);
    return { width, height, ...view, pixelRatio: options.pixelRatio ?? 1, scale: 1 };
  }
  const width = bounds.width + 2 * EXPORT_PADDING;
  const height = bounds.height + 2 * EXPORT_PADDING;
  let pixelRatio = options.pixelRatio ?? 2;
  let zoom = 1;
  if (options.format !== "svg") {
    // The most device pixels per CSS pixel this picture can have.
    const limit = Math.min(MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
    if (limit < pixelRatio) {
      // First less sharp; only below 1:1 does the picture itself get smaller.
      pixelRatio = Math.max(1, limit);
      if (limit < 1) zoom = limit;
    }
  }
  return {
    width: Math.ceil(width * zoom),
    height: Math.ceil(height * zoom),
    x: (EXPORT_PADDING - bounds.x) * zoom,
    y: (EXPORT_PADDING - bounds.y) * zoom,
    zoom,
    pixelRatio,
    scale: zoom,
  };
}

/**
 * An off-screen copy of the canvas, in the light theme, framed as the picture: a bare
 * `.react-flow` (so React Flow's and the app's canvas styles still apply) the picture's
 * size, holding a deep copy of the viewport moved to show the whole map. The frame is
 * what gets drawn, so its white fills the whole picture — in an SVG too. (Drawing the
 * moving viewport layer put the white on a box starting at the map's origin, and any
 * idea above or left of it sat on nothing; a PNG hid that by painting its canvas white.)
 */
function lightCopy(live: HTMLElement, viewport: HTMLElement, plan: CapturePlan) {
  const frame = live.cloneNode(false) as HTMLElement;
  frame.classList.add(EXPORT_LIGHT_CLASS);
  frame.classList.remove("dark");
  frame.removeAttribute("id");
  frame.style.width = `${plan.width}px`;
  frame.style.height = `${plan.height}px`;
  const copy = viewport.cloneNode(true) as HTMLElement;
  copy.style.transform = `translate(${plan.x}px, ${plan.y}px) scale(${plan.zoom})`;
  frame.appendChild(copy);
  // A plain wrapper holds the frame out of sight, so the frame itself is never moved:
  // html-to-image copies every computed style, logical twins (inset-inline) included,
  // and an off-screen `left` on the frame came through them into the drawing — blank.
  const stage = document.createElement("div");
  stage.setAttribute("aria-hidden", "true");
  stage.inert = true;
  Object.assign(stage.style, {
    position: "fixed",
    left: `${-(plan.width + 100)}px`,
    top: "0px",
    pointerEvents: "none",
  });
  stage.appendChild(frame);
  document.body.appendChild(stage);
  return { frame, viewport: copy, remove: () => stage.remove() };
}

// html-to-image copies an <svg> whole and never restyles what is inside it, and the
// picture carries no stylesheet: a shape painted by a class or a CSS variable (a
// diamond's fill-card, its var(--border) outline) fell back to SVG's own default —
// solid black — in every PNG/SVG/PDF export and thumbnail. So each SVG element gets
// its computed paint written onto it first (read in the light copy, so light colours).
const SVG_PAINT = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
] as const;

export function inlineSvgPaint(root: Element): void {
  const inside = Array.from(root.querySelectorAll<SVGElement>("svg *"));
  // Read everything, then write: a write between reads would re-run styles each time.
  const paints = inside.map((el) => {
    const style = getComputedStyle(el);
    return SVG_PAINT.map((name) => style.getPropertyValue(name));
  });
  inside.forEach((el, i) => SVG_PAINT.forEach((name, j) => el.style.setProperty(name, paints[i][j])));
}

/** The longest an export waits for the copy's pictures before drawing anyway. */
export const IMAGE_WAIT_MS = 5000;

/**
 * A copied <img> loads its picture again (from cache, but not at once), and one drawn
 * before it has loaded comes out empty — so wait for each to load or fail.
 */
export async function imagesLoaded(root: HTMLElement, timeoutMs = IMAGE_WAIT_MS): Promise<void> {
  const pending = Array.from(root.querySelectorAll("img"))
    .filter((img) => !img.complete)
    .map(
      (img) =>
        new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        }),
    );
  if (pending.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(pending), new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

/**
 * A picture of the map, or null when there is no canvas (outline view) or nothing on it.
 * Never touches the live canvas's view.
 */
export async function captureMap(options: CaptureOptions): Promise<Capture | null> {
  const live = document.querySelector<HTMLElement>(".react-flow");
  const viewport = live?.querySelector<HTMLElement>(".react-flow__viewport");
  if (!live || !viewport) return null;
  const bounds = contentBounds(viewport);
  if (!bounds) return null;

  const plan = planCapture(bounds, options);
  const stage = lightCopy(live, viewport, plan);
  try {
    const quick = options.quickDraw?.(viewport, stage.viewport, plan);
    if (quick) return { dataUrl: quick, width: plan.width, height: plan.height, scale: plan.scale };
    inlineSvgPaint(stage.viewport);
    await imagesLoaded(stage.viewport);
    const draw = options.format === "png" ? toPng : options.format === "jpeg" ? toJpeg : toSvg;
    const dataUrl = await draw(stage.frame, {
      width: plan.width,
      height: plan.height,
      pixelRatio: plan.pixelRatio,
      quality: options.quality,
      backgroundColor: "#ffffff",
      filter: keepInExport,
    });
    return { dataUrl, width: plan.width, height: plan.height, scale: plan.scale };
  } finally {
    stage.remove();
  }
}
