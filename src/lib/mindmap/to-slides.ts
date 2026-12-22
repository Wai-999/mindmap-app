import type { MindmapContent } from "@/types/mindmap";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { hasMyanmar } from "@/lib/i18n/script";

export interface Slide {
  nodeId: string;
  label: string;
  depth: number;
  note?: string;
  imageAttachmentUrl?: string;
  /** The idea's own colour, shown as a small accent above the title (2b-13). */
  color?: string;
}

// Minimal shape this only needs from an Attachment row — kept decoupled from the
// Prisma type so this stays a pure function, easy to unit-test without a DB.
export interface AttachmentLike {
  nodeId: string;
  url: string;
  mimeType: string;
}

// Depth-first pre-order slide sequence across the whole forest (every root's tree, in
// turn) — one slide per node. Shared by the live presentation overlay and the PPTX
// exporter (Phase 14), so both walk the mindmap in exactly the same order.
export function exportToSlides(
  content: MindmapContent,
  attachments: AttachmentLike[] = [],
): Slide[] {
  const slides: Slide[] = [];

  walkForestPreOrder(content.nodes, content.edges, (node, depth) => {
    // First image attachment for this node, if any — a node could have several
    // attachments, but a slide only has room for one illustrative image.
    const image = attachments.find(
      (a) => a.nodeId === node.id && a.mimeType.startsWith("image/"),
    );

    slides.push({
      nodeId: node.id,
      // An empty picture or file idea is named what it is, as everywhere else (node-label.ts).
      label: node.data.label || (node.data.imageOnly ? "Image" : node.data.fileOnly ? "File" : "Untitled idea"),
      depth,
      note: node.data.note,
      imageAttachmentUrl: image?.url,
      color: node.data.color,
    });
  });

  return slides;
}

// ── How big a slide's title is drawn (2b-13) ─────────────────────────────────────
// A short title fills the screen; a long one steps down so it still fits. Length is
// counted in graphemes (Unicode's user-perceived characters), not code points: ကြို is
// one grapheme of four code points. (By Unicode's rule ာ and း, which stand to the
// right of their letter, are graphemes of their own — so ရော is two.)
// A Burmese grapheme is also wider than a Latin letter and its lines are taller, so it
// counts for more: measured in the app's own font (Noto Sans Myanmar vs Geist, 60px
// semibold) it is 1.34× as wide on average and up to 1.57×; 1.5 also allows for the
// taller lines (leading 1.6).

export const MYANMAR_GRAPHEME_WEIGHT = 1.5;

// [the most weighted letters that still fit, the size], largest first.
const TITLE_STEPS = [
  [12, "text-6xl"],
  [24, "text-5xl"],
  [48, "text-4xl"],
  [96, "text-3xl"],
] as const;
const LONG_TITLE = "text-2xl";

let segmenter: Intl.Segmenter | null | undefined;
const STANDALONE_MARK = /[\u102B\u102C\u1038]/;

export function graphemes(text: string): string[] {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
  }
  if (segmenter) return Array.from(segmenter.segment(text), (s) => s.segment);
  // Without Intl.Segmenter: a mark stays with the letter before it — except the ones
  // Unicode lets stand alone (ါ ာ း).
  const out: string[] = [];
  for (const ch of text) {
    if (out.length > 0 && /\p{M}/u.test(ch) && !STANDALONE_MARK.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** Only for tests: forget the cached segmenter so a stubbed Intl is picked up. */
export function resetGraphemeSegmenter(): void {
  segmenter = undefined;
}

export function titleWeight(label: string): number {
  let weight = 0;
  for (const g of graphemes(label.trim())) weight += hasMyanmar(g) ? MYANMAR_GRAPHEME_WEIGHT : 1;
  return weight;
}

export function fitTitleSize(label: string): string {
  const weight = titleWeight(label);
  for (const [most, size] of TITLE_STEPS) if (weight <= most) return size;
  return LONG_TITLE;
}
