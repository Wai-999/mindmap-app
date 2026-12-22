import { captureMap } from "@/lib/export/capture";
import { shouldSketch, sketchMap } from "@/lib/export/sketch";

const MAX_THUMBNAIL_BYTES = 150_000;
// The dashboard card shows it at 4:3.
export const THUMBNAIL_SIZE = { width: 480, height: 360 };

// The whole map fitted into the card, in the light theme — taken off-screen, so the
// user's view never moves (2b-14; before, this was whatever happened to be on screen).
// A big or far-zoomed-out map is sketched instead of drawn in full, which froze the
// editor (2b-19; see sketch.ts).
export async function captureThumbnail(): Promise<string | null> {
  try {
    const picture = await captureMap({
      format: "jpeg",
      fit: THUMBNAIL_SIZE,
      quality: 0.7,
      quickDraw: (live, copy, plan) =>
        shouldSketch(live.querySelectorAll(".react-flow__node").length, plan.zoom)
          ? sketchMap(live, copy, plan, { format: "jpeg", quality: 0.7 })
          : null,
    });
    return picture && picture.dataUrl.length <= MAX_THUMBNAIL_BYTES ? picture.dataUrl : null;
  } catch {
    return null;
  }
}
