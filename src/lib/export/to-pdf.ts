import { captureMap, type Capture } from "@/lib/export/capture";

// Acrobat's largest page side (200 in). A bigger map is put on a page this size.
export const PDF_MAX_SIDE_PT = 14400;

// The map's picture (see capture.ts) on one page of its own shape — entirely
// client-side, no server rendering.
//
// Dynamically imported — jsPDF is only needed when a user actually exports to PDF, so
// it's kept out of the editor's main bundle.
export async function exportMapAsPdf(filename: string): Promise<Capture | null> {
  const picture = await captureMap({ format: "png" });
  if (!picture) return null;
  const { jsPDF } = await import("jspdf");

  const fit = Math.min(1, PDF_MAX_SIDE_PT / Math.max(picture.width, picture.height));
  const width = picture.width * fit;
  const height = picture.height * fit;
  const pdf = new jsPDF({
    orientation: width >= height ? "landscape" : "portrait",
    unit: "pt",
    format: [width, height],
  });
  // "FAST" deflates the picture. Without it jsPDF stores it raw — the picture's PNG
  // has an alpha channel, which jsPDF unpacks into a separate mask — ~4 MB for a small map.
  pdf.addImage(picture.dataUrl, "PNG", 0, 0, width, height, undefined, "FAST");
  pdf.save(`${filename}.pdf`);
  return picture;
}
