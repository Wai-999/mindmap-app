import type { Liveblocks } from "@liveblocks/node";

// A map's title lives in its room too, so a rename made in one tab reaches the others
// (and whichever tab saves). A room outlives the tabs in it, though: a rename made
// where no room is involved — the dashboard's Rename — must reach the room as well, or
// the next tab to open the map would take the room's older title and save it back.

type RoomStorageWriter = Pick<Liveblocks, "mutateStorage">;

/**
 * Sets the title in the map's room, if the room holds the map. Never throws, never
 * makes a room or fills an empty one (filling stays with the token route, from the
 * saved map, which by then has this title).
 */
export async function setRoomTitle(
  client: RoomStorageWriter,
  roomId: string,
  title: string,
  { timeoutMs = 4000 }: { timeoutMs?: number } = {},
): Promise<"set" | "no-room" | "failed"> {
  try {
    let held = false;
    await client.mutateStorage(
      roomId,
      ({ root }) => {
        // A room without the map's ideas hasn't been filled: leave it empty.
        if (root.get("nodes") === undefined) return;
        held = true;
        if (root.get("title") !== title) root.set("title", title);
      },
      { signal: AbortSignal.timeout(timeoutMs) },
    );
    return held ? "set" : "no-room";
  } catch (err) {
    const status = typeof err === "object" && err !== null && "status" in err ? (err as { status: unknown }).status : undefined;
    if (status === 404) return "no-room";
    console.warn(`[liveblocks] couldn't set the title in ${roomId}; tabs opening it may show the old title until it's renamed there`, err);
    return "failed";
  }
}
