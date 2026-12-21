import { captureMap } from "@/lib/export/capture";

const MAX_THUMBNAIL_BYTES = 150_000;
// The dashboard card shows it at 4:3.
export const THUMBNAIL_SIZE = { width: 480, height: 360 };

// The whole map fitted into the card, in the light theme — taken off-screen, so the
// user's view never moves (2b-14; before, this was whatever happened to be on screen).
export async function captureThumbnail(): Promise<string | null> {
  try {
    const picture = await captureMap({ format: "jpeg", fit: THUMBNAIL_SIZE, quality: 0.7 });
    return picture && picture.dataUrl.length <= MAX_THUMBNAIL_BYTES ? picture.dataUrl : null;
  } catch {
    return null;
  }
}
