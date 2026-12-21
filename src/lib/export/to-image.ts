import { toPng, toSvg } from "html-to-image";
import type { ReactFlowInstance } from "@xyflow/react";

export type ImageFormat = "png" | "svg";

// [data-export-hide]: editing chrome drawn on the canvas itself, e.g. a selected
// link's bar and selection band.
const CHROME_SELECTOR =
  ".react-flow__controls, .react-flow__minimap, .react-flow__panel, .react-flow__background, [data-drop-ring], [data-export-hide]";

/**
 * A picture of the whole map: fits all content into view, hides the canvas controls
 * (zoom buttons, minimap, background dots) and returns the snapshot as a data URL —
 * or null when the canvas isn't showing (outline view). Runs entirely in the page.
 */
export async function captureCanvas(
  reactFlowInstance: ReactFlowInstance,
  format: ImageFormat,
  backgroundColor = "#ffffff",
): Promise<string | null> {
  const rfEl = document.querySelector<HTMLElement>(".react-flow");
  if (!rfEl) return null;

  reactFlowInstance.fitView({ padding: 0.15, duration: 0 });
  // Let the fitView reflow apply before we snapshot.
  await new Promise((resolve) => setTimeout(resolve, 100));

  const hiddenEls = Array.from(rfEl.querySelectorAll<HTMLElement>(CHROME_SELECTOR));
  const previousDisplay = hiddenEls.map((el) => el.style.display);
  hiddenEls.forEach((el) => (el.style.display = "none"));

  try {
    const capture = format === "png" ? toPng : toSvg;
    return await capture(rfEl, { backgroundColor, pixelRatio: 2 });
  } finally {
    hiddenEls.forEach((el, i) => (el.style.display = previousDisplay[i]));
  }
}

export async function exportCanvasAsImage(
  reactFlowInstance: ReactFlowInstance,
  format: ImageFormat,
  filename: string,
): Promise<void> {
  const dataUrl = await captureCanvas(reactFlowInstance, format);
  if (!dataUrl) return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `${filename}.${format}`;
  link.click();
}
