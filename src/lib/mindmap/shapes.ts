import type { NodeShape, NodeSize } from "@/types/mindmap";

// Every node shape's geometry and display metadata, in one place: the node
// renderer draws from it, and the shape grid (Insert ▸ Shapes, Change shape)
// previews from it.

// Shapes drawn by an SVG behind the card (outline + fill), in a fixed box rather
// than shrink-wrapping the label: every polygon, plus the ellipse. Rounded,
// rectangle and pill stay plain CSS boxes.
export const POLYGON_SHAPES: ReadonlySet<string> = new Set([
  "diamond",
  "triangle",
  "pentagon",
  "parallelogram",
  "chevron",
  "ellipse",
]);

// Point lists for every polygon shape, in a shared 0-100 viewBox: an SVG polygon
// drawn behind the card's content, with preserveAspectRatio="none" so it stretches
// to whatever the node's actual (possibly manually resized) box is, rather than
// staying square. (The ellipse is an <ellipse>, not a point list.)
export const SHAPE_POINTS: Record<string, string> = {
  diamond: "50,3 97,50 50,97 3,50",
  triangle: "50,3 97,97 3,97",
  pentagon: "50,3 96,35 78,89 22,89 4,35",
  parallelogram: "20,10 100,10 80,90 0,90",
  chevron: "0,25 60,25 60,5 100,50 60,95 60,75 0,75",
};

// The largest axis-aligned rectangle that fits inside each shape, as fractions of
// the box's own width/height (with a little extra margin beyond the true
// geometric maximum for breathing room) — content is padded by exactly these
// fractions so a label stays inside the visible outline instead of overflowing
// past its slanted edges. Worked out per shape from SHAPE_POINTS:
// - diamond: vertices at the box's edge-midpoints, so the biggest inscribed
//   rectangle is exactly the centered 50%-width/50%-height box.
// - triangle: apex up, base at the bottom — the biggest rectangle sitting on the
//   base is 50% of the base width and the bottom 50% of the height.
// - pentagon: the lower (flat-bottomed) trapezoid section is the safe area — its
//   narrowest point (the base, 56% wide) bounds the whole section from the
//   shoulder line down.
// - parallelogram: a full-height band clear of both slanted sides.
// - chevron: the rectangular body to the left of the arrowhead.
// - ellipse: the largest inscribed rectangle has half-sides r/√2, i.e. an inset of
//   (1 − 1/√2)/2 ≈ 0.146 per side.
export const SHAPE_SAFE_ZONE: Record<string, { top: number; right: number; bottom: number; left: number }> = {
  diamond: { top: 0.28, right: 0.28, bottom: 0.28, left: 0.28 },
  triangle: { top: 0.54, right: 0.27, bottom: 0.08, left: 0.27 },
  pentagon: { top: 0.37, right: 0.24, bottom: 0.13, left: 0.24 },
  parallelogram: { top: 0.12, right: 0.22, bottom: 0.12, left: 0.22 },
  chevron: { top: 0.28, right: 0.44, bottom: 0.28, left: 0.06 },
  ellipse: { top: 0.15, right: 0.15, bottom: 0.15, left: 0.15 },
};

// A drawn shape can't shrink-wrap its label the way a plain rectangle does — the
// safe-zone padding above only keeps content inside the outline if the box's own
// size is actually known, which shrink-to-fit sizing can't give us. So an
// un-resized shape node gets a fixed default size instead (still scaled by the
// small/medium/large preset), and only grows from there once manually resized.
export const SHAPE_DEFAULT_WIDTH: Record<NodeSize, number> = { small: 130, medium: 170, large: 230 };

// Height-to-width ratio of that default box, per shape — diamond/pentagon/ellipse
// read naturally square-ish, triangle a touch shorter, parallelogram/chevron are
// intentionally wide rather than square.
export const SHAPE_ASPECT: Record<string, number> = {
  diamond: 1,
  triangle: 0.86,
  pentagon: 0.95,
  parallelogram: 0.55,
  chevron: 0.5,
  ellipse: 1,
};

// The shape grid's tiles, in its 3×3 order.
export const SHAPE_META: readonly { value: NodeShape; label: string }[] = [
  { value: "rounded", label: "Rounded" },
  { value: "ellipse", label: "Circle" },
  { value: "rectangle", label: "Rectangle" },
  { value: "triangle", label: "Triangle" },
  { value: "pentagon", label: "Pentagon" },
  { value: "diamond", label: "Diamond" },
  { value: "pill", label: "Pill" },
  { value: "parallelogram", label: "Parallelogram" },
  { value: "chevron", label: "Block arrow" },
];

const KNOWN_SHAPES: ReadonlySet<string> = new Set(SHAPE_META.map((m) => m.value));

/**
 * The shape to draw. A map saved by a newer version may name a shape this build
 * doesn't know; it's kept in the data as-is (so it survives saves) but drawn as
 * the default rounded card.
 */
export function toKnownShape(shape: unknown): NodeShape {
  return typeof shape === "string" && KNOWN_SHAPES.has(shape) ? (shape as NodeShape) : "rounded";
}
