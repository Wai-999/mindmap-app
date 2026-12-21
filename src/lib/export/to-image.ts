import { captureMap, type Capture } from "@/lib/export/capture";
import { downloadDataUrl } from "@/lib/export/download";

export type ImageFormat = "png" | "svg";

/**
 * Saves a picture of the whole map (light theme, drawn off-screen — the view on screen
 * never moves). Returns the picture, or null when there is nothing to draw.
 */
export async function exportMapAsImage(format: ImageFormat, filename: string): Promise<Capture | null> {
  const picture = await captureMap({ format });
  if (picture) await downloadDataUrl(`${filename}.${format}`, picture.dataUrl);
  return picture;
}
