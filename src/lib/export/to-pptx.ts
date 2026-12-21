import type { MindmapContent } from "@/types/mindmap";
import { exportToSlides, type AttachmentLike, type Slide } from "@/lib/mindmap/to-slides";
import { hasMyanmar } from "@/lib/i18n/script";

// One slide per node, in the same depth-first order as the live presentation overlay
// (both consume lib/mindmap/to-slides.ts) — title is the node's label, body is its
// note as plain text (mapping Markdown to PPTX rich-text runs is a bigger lift than
// scoped here), and the first image attachment (if any) beside or below it.
//
// Dynamically imported — pptxgenjs is a fairly large dependency only needed when a
// user actually exports to PowerPoint, so it's kept out of the editor's main bundle.

// ── Layout (2b-14): an explicit 16:9 slide, in inches (pptxgenjs's LAYOUT_16x9) ────
export const SLIDE_W = 10;
export const SLIDE_H = 5.625;
const MARGIN = 0.5;
const GAP = 0.3;
const BODY_TOP = 1.5;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The idea's colour, as on the live slides (2b-13). */
export const ACCENT_BOX: Box = { x: MARGIN, y: 0.3, w: 0.8, h: 0.06 };
export const TITLE_BOX: Box = { x: MARGIN, y: 0.45, w: SLIDE_W - 2 * MARGIN, h: 0.9 };
const BODY: Box = { x: MARGIN, y: BODY_TOP, w: SLIDE_W - 2 * MARGIN, h: SLIDE_H - BODY_TOP - MARGIN };
const COLUMN_W = (BODY.w - GAP) / 2;

/** Where a slide's note and picture go: side by side when it has both, else full width. */
export function slideLayout(hasNote: boolean, hasImage: boolean): { note?: Box; image?: Box } {
  if (hasNote && hasImage) {
    return { note: { ...BODY, w: COLUMN_W }, image: { ...BODY, x: BODY.x + COLUMN_W + GAP, w: COLUMN_W } };
  }
  if (hasNote) return { note: BODY };
  if (hasImage) return { image: BODY };
  return {};
}

/**
 * The largest box of the picture's shape inside `box`, centred — "contain". Worked out
 * here rather than with pptxgenjs's `sizing: contain`, which crops with negative
 * insets; a plainly sized picture looks the same in every app that opens the file.
 */
export function containBox(imageWidth: number, imageHeight: number, box: Box): Box {
  if (!(imageWidth > 0 && imageHeight > 0)) return box;
  const scale = Math.min(box.w / imageWidth, box.h / imageHeight);
  const w = imageWidth * scale;
  const h = imageHeight * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

export interface SlideImage {
  /** A data: URL, so the file never depends on reaching the app again. */
  data: string;
  width: number;
  height: number;
}

// PowerPoint, Keynote and LibreOffice all read these; anything else is redrawn as PNG.
const PORTABLE_TYPES = new Set(["image/png", "image/jpeg", "image/gif"]);

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** An attachment, fetched and embedded; null when it can't be read (the slide goes without). */
export async function loadSlideImage(url: string): Promise<SlideImage | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    let data: string;
    if (PORTABLE_TYPES.has(blob.type)) {
      data = await blobToDataUrl(blob);
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0);
      data = canvas.toDataURL("image/png");
    }
    bitmap.close();
    return { data, width, height };
  } catch {
    return null;
  }
}

const HEX_COLOUR = /^#([0-9a-f]{6})$/i;

export async function exportToPptx(
  title: string,
  content: MindmapContent,
  attachments: AttachmentLike[],
  loadImage: (url: string) => Promise<SlideImage | null> = loadSlideImage,
): Promise<Blob> {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  pptx.title = title;

  const slides = exportToSlides(content, attachments);
  const slidesToRender: Slide[] = slides.length > 0 ? slides : [{ nodeId: "", label: title, depth: 0 }];
  const images = await Promise.all(slidesToRender.map((s) => (s.imageAttachmentUrl ? loadImage(s.imageAttachmentUrl) : null)));

  slidesToRender.forEach((slide, i) => {
    const pptxSlide = pptx.addSlide();
    const accent = slide.color && HEX_COLOUR.exec(slide.color);
    if (accent) {
      pptxSlide.addShape(pptx.ShapeType.rect, { ...ACCENT_BOX, fill: { color: accent[1] }, line: { color: accent[1] } });
    }
    pptxSlide.addText(slide.label, {
      ...TITLE_BOX,
      fontSize: 28,
      bold: true,
      valign: "top",
      fit: "shrink",
      lang: hasMyanmar(slide.label) ? "my-MM" : undefined,
    });

    const image = images[i];
    const layout = slideLayout(!!slide.note, !!image);
    if (slide.note && layout.note) {
      pptxSlide.addText(slide.note, {
        ...layout.note,
        fontSize: 16,
        color: "444444",
        valign: "top",
        fit: "shrink",
        lang: hasMyanmar(slide.note) ? "my-MM" : undefined,
      });
    }
    if (image && layout.image) {
      pptxSlide.addImage({ data: image.data, ...containBox(image.width, image.height, layout.image) });
    }
  });

  const output = await pptx.write();
  return output as Blob;
}
