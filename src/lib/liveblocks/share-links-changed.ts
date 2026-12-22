import type { Liveblocks } from "@liveblocks/node";

// Turning a share link off (or changing what it allows) used to reach only new visits:
// someone with the map already open stayed in its live room, still seeing — and, with an
// edit link, still making — changes, and could keep being the one tab that saves while
// every save it sent was refused (3w-3). So the room is told, and each visitor's tab
// checks its own link again (use-share-access-watch.ts).

export const SHARE_LINKS_CHANGED = "share-links-changed";

export function isShareLinksChanged(event: unknown): boolean {
  return typeof event === "object" && event !== null && (event as { type?: unknown }).type === SHARE_LINKS_CHANGED;
}

/** Tells everyone in the map's room that its links changed. Never throws. */
export async function announceShareLinksChanged(
  client: Pick<Liveblocks, "broadcastEvent">,
  roomId: string,
  { timeoutMs = 4000 }: { timeoutMs?: number } = {},
): Promise<"sent" | "no-room" | "failed"> {
  try {
    await client.broadcastEvent(roomId, { type: SHARE_LINKS_CHANGED }, { signal: AbortSignal.timeout(timeoutMs) });
    return "sent";
  } catch (err) {
    const status = typeof err === "object" && err !== null && "status" in err ? (err as { status: unknown }).status : undefined;
    if (status === 404) return "no-room"; // nobody has the map open
    console.warn(`[liveblocks] couldn't tell ${roomId} a share link changed; visitors with it open notice on their next save or when they come back to the tab`, err);
    return "failed";
  }
}
