import { keepInExport, parseTranslate, type CapturePlan } from "@/lib/export/capture";

// ── A quick sketch of a big map, for its dashboard thumbnail (2b-19) ─────────────
// html-to-image copies about 350 computed style properties onto every element of the
// map — about 16 per idea — all in one go on the main thread. On a 300-idea map that
// froze the editor for over two seconds after a save (eight on 800), every 30 s while
// editing. Fitted into a 480×360 card, a map that big has labels a pixel or two tall,
// so the sketch draws what can still be seen: each idea's box or shape in its own
// colours, every line along its own path, each picture, and labels as soft bars.
// Thumbnails of small maps, and every export, are still drawn in full.

/** More ideas on the canvas than this, and the thumbnail is sketched… */
export const SKETCH_ABOVE_IDEAS = 150;
/**
 * …or when the whole map fits the card at less than this: a label is then under 4px
 * in the picture (about 2px on the dashboard card) and an icon a speck, so the sketch
 * loses nothing anyone could read — and a 100-idea map no longer stalls for a second.
 */
export const SKETCH_BELOW_ZOOM = 0.25;

export function shouldSketch(ideas: number, zoom: number): boolean {
  return ideas > SKETCH_ABOVE_IDEAS || zoom < SKETCH_BELOW_ZOOM;
}

// Computed colours: see-through comes back as rgba(…, 0); a stroke can be "none".
function visible(colour: string): boolean {
  return colour !== "" && colour !== "none" && !/^rgba\(.*,\s*0\)$/.test(colour);
}

function opacityOf(el: Element): number {
  const value = parseFloat(getComputedStyle(el).opacity);
  return Number.isFinite(value) ? value : 1;
}

// "6 4" → [6, 4]; "none" or nothing → [] (a solid line).
function dashes(value: string): number[] {
  return value
    .split(/[\s,]+/)
    .map(parseFloat)
    .filter((n) => Number.isFinite(n));
}

function kept(el: Element, root: Element): boolean {
  for (let at: Element | null = el; at && at !== root; at = at.parentElement) if (!keepInExport(at)) return false;
  return true;
}

function box(x: number, y: number, width: number, height: number, radius: number): Path2D {
  const path = new Path2D();
  if (typeof path.roundRect === "function" && radius > 0) path.roundRect(x, y, width, height, radius);
  else path.rect(x, y, width, height);
  return path;
}

/** Where a diamond, ellipse… keeps its outline: an SVG in the card (mindmap-node). */
export const SHAPE_OUTLINE = ":scope > [data-shape-outline] > polygon, :scope > [data-shape-outline] > ellipse";

// That outline is a 0–100 box stretched to the idea, its card left see-through. Null
// if it can't be read.
function outlinePath(outline: Element, x: number, y: number, width: number, height: number): Path2D | null {
  const sx = width / 100;
  const sy = height / 100;
  const path = new Path2D();
  if (outline.localName === "ellipse") {
    const n = (name: string) => parseFloat(outline.getAttribute(name) ?? "");
    const [cx, cy, rx, ry] = [n("cx"), n("cy"), n("rx"), n("ry")];
    if (![cx, cy, rx, ry].every(Number.isFinite)) return null;
    path.ellipse(x + cx * sx, y + cy * sy, rx * sx, ry * sy, 0, 0, 2 * Math.PI);
    return path;
  }
  const points = (outline.getAttribute("points") ?? "")
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(",").map(Number));
  if (points.length < 3 || !points.every((p) => p.length === 2 && p.every(Number.isFinite))) return null;
  points.forEach(([px, py], i) => (i === 0 ? path.moveTo : path.lineTo).call(path, x + px * sx, y + py * sy));
  path.closePath();
  return path;
}

/**
 * Draws the sketch. `live` is the canvas's viewport (laid out, pictures loaded): where
 * everything is and how big. `copy` is the light-theme copy of it (capture.ts's
 * lightCopy): what colour everything is. Null when there's no 2D canvas to draw on.
 */
export function sketchMap(
  live: HTMLElement,
  copy: HTMLElement,
  plan: CapturePlan,
  options: { format: "png" | "jpeg"; quality?: number },
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(plan.width * plan.pixelRatio));
  canvas.height = Math.max(1, Math.round(plan.height * plan.pixelRatio));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const k = plan.pixelRatio;
  ctx.setTransform(k * plan.zoom, 0, 0, k * plan.zoom, k * plan.x, k * plan.y);
  // A line or border at least one pixel of the picture wide: a 2px border fitted at
  // 0.15 is a third of a pixel, and a white card on the white page all but vanishes
  // (the full drawing has the cards' shadows to show them).
  const hairline = 1 / (k * plan.zoom);

  // Stacked as on the canvas (3-1): ideas by layer, then page order; lines under the
  // ideas, except those sent behind them (below layer 0). A deep copy keeps the live
  // order, so the n-th line or idea of one is the n-th of the other.
  const liveNodes = live.querySelectorAll<HTMLElement>(".react-flow__node");
  const copyNodes = copy.querySelectorAll<HTMLElement>(".react-flow__node");
  const layerOf = (i: number) => parseInt(liveNodes[i].style.zIndex, 10) || 0;
  const stacked = [...liveNodes.keys()].sort((a, b) => layerOf(a) - layerOf(b) || a - b);
  const behindLines = stacked.filter((i) => layerOf(i) < 0);

  const livePaths = live.querySelectorAll<SVGPathElement>(".react-flow__edge-path");
  const copyPaths = copy.querySelectorAll<SVGPathElement>(".react-flow__edge-path");
  const drawLine = (path: SVGPathElement, i: number) => {
    const look = copyPaths[i];
    const d = path.getAttribute("d");
    if (!look || !d || !kept(path, live)) return;
    const style = getComputedStyle(look);
    if (!visible(style.stroke)) return;
    ctx.globalAlpha = opacityOf(look);
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = Math.max(parseFloat(style.strokeWidth) || 1, hairline);
    ctx.setLineDash(dashes(style.strokeDasharray));
    ctx.stroke(new Path2D(d));
  };

  const drawIdea = (i: number) => {
    const node = liveNodes[i];
    const look = copyNodes[i];
    const at = parseTranslate(node.style.transform);
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    if (!look || !at || !width || !height) return;
    const alpha = opacityOf(look);
    const card = (look.firstElementChild as HTMLElement | null) ?? look;
    const style = getComputedStyle(card);
    ctx.globalAlpha = alpha;
    const outline = card.querySelector(SHAPE_OUTLINE);
    const outlined = outline && outlinePath(outline, at.x, at.y, width, height);
    if (outline && outlined) {
      const line = getComputedStyle(outline);
      if (visible(line.fill)) {
        ctx.fillStyle = line.fill;
        ctx.fill(outlined);
      }
      if (visible(line.stroke)) {
        ctx.strokeStyle = line.stroke;
        ctx.lineWidth = Math.max(parseFloat(line.strokeWidth) || 1, hairline);
        ctx.stroke(outlined);
      }
    } else {
      const shape = box(at.x, at.y, width, height, Math.min(parseFloat(style.borderTopLeftRadius) || 0, width / 2, height / 2));
      if (visible(style.backgroundColor)) {
        ctx.fillStyle = style.backgroundColor;
        ctx.fill(shape);
      }
      const border = parseFloat(style.borderTopWidth) || 0;
      if (border > 0 && visible(style.borderTopColor)) {
        ctx.strokeStyle = style.borderTopColor;
        ctx.lineWidth = Math.max(border, hairline);
        ctx.stroke(shape);
      }
    }
    // Pictures, where they sit in the idea (measured on screen, then put back to the
    // map's own scale).
    const nodeRect = node.getBoundingClientRect();
    const scale = nodeRect.width / width || 1;
    let pictured = false;
    for (const img of node.querySelectorAll("img")) {
      if (!img.complete || img.naturalWidth === 0 || !kept(img, live)) continue;
      const r = img.getBoundingClientRect();
      try {
        ctx.drawImage(img, at.x + (r.left - nodeRect.left) / scale, at.y + (r.top - nodeRect.top) / scale, r.width / scale, r.height / scale);
        pictured = true;
      } catch {
        // A picture the canvas can't take (another site's, say) is left as its box.
      }
    }
    if (pictured && !(node.textContent ?? "").trim()) return;
    // The label as a soft bar in its own colour, inside the card's padding (a shape's
    // padding is the part of it a label fits in).
    const bar = Math.max(2, Math.min(height * 0.3, (parseFloat(style.fontSize) || 14) * 0.6));
    const left = Math.max(width * 0.15, parseFloat(style.paddingLeft) || 0);
    const right = Math.min(width * 0.85, width - (parseFloat(style.paddingRight) || 0));
    if (right <= left) return;
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = visible(style.color) ? style.color : "#0f172a";
    ctx.fillRect(at.x + left, at.y + (height - bar) / 2, right - left, bar);
  };

  behindLines.forEach(drawIdea);
  livePaths.forEach(drawLine);
  ctx.setLineDash([]);
  stacked.slice(behindLines.length).forEach(drawIdea);

  return canvas.toDataURL(options.format === "png" ? "image/png" : "image/jpeg", options.quality);
}
