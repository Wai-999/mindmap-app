import { LiveObject, toPlainLson, type JsonObject, type LsonObject } from "@liveblocks/client";
import type { Liveblocks } from "@liveblocks/node";

import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// A new room is filled once, here on the server, from the saved map — before any tab
// gets a token for it. Left to the tabs (@liveblocks/zustand fills the keys a room
// lacks once its storage loads), two tabs opening a brand-new room within a round
// trip both filled it, each with its own new list; the server kept the last, and an
// edit sent to the other list was dropped without a word (DECISION_LOG #321).

type RoomStorageClient = Pick<Liveblocks, "initializeStorageDocument" | "getOrCreateRoom">;
type StorageDocument = Parameters<Liveblocks["initializeStorageDocument"]>[1];
/**
 * What a room holds: the map's ideas, lines and title (liveblocks-store's storageMapping),
 * and which saved copy they are — its updatedAt (3w-1b, room-saved-at.ts).
 */
export type RoomContent = { nodes: MindmapNode[]; edges: MindmapEdge[]; title: string; savedAt?: string };

/**
 * The room's storage exactly as @liveblocks/zustand builds it from these lists: the
 * same call it makes (reconcilePartially on the root), so every idea is the same tree
 * of LiveObjects and LiveLists the tabs would have made — later edits stay per idea.
 */
export function roomDocument(content: RoomContent): StorageDocument {
  const root = new LiveObject<LsonObject>({});
  const { nodes, edges, title, savedAt } = content;
  root.reconcilePartially({ nodes, edges, title, ...(savedAt ? { savedAt } : {}) } as unknown as JsonObject);
  return toPlainLson(root) as StorageDocument;
}

// Rooms this server process has seen filled — so only a room's first token costs a
// request. Bounded: past the cap it starts over (a forgotten room just answers "already
// filled" again).
const filled = new Set<string>();
const MAX_REMEMBERED = 5000;

function remember(roomId: string) {
  if (filled.size >= MAX_REMEMBERED) filled.clear();
  filled.add(roomId);
}

/** Test seam: forget every room. */
export function forgetFilledRooms() {
  filled.clear();
}

function statusOf(err: unknown): unknown {
  return typeof err === "object" && err !== null && "status" in err ? (err as { status: unknown }).status : undefined;
}

export type FillResult = "filled" | "already" | "failed";

/**
 * Fills the room from the saved map unless it already holds something. Liveblocks only
 * initializes an existing room whose storage is empty (409 otherwise), so a room in use
 * is never overwritten and two requests at once fill it once. Never throws: on a failure
 * (network, timeout, outage) the tabs fill it as before.
 */
export async function fillRoomOnce(
  client: RoomStorageClient,
  roomId: string,
  content: RoomContent,
  { timeoutMs = 4000 }: { timeoutMs?: number } = {},
): Promise<FillResult> {
  if (filled.has(roomId)) return "already";
  const signal = AbortSignal.timeout(timeoutMs);
  const document = roomDocument(content);
  try {
    try {
      await client.initializeStorageDocument(roomId, document, { signal });
    } catch (err) {
      if (statusOf(err) !== 404) throw err;
      // No such room yet. Private by default: it's reached only through this route's tokens.
      await client.getOrCreateRoom(roomId, { defaultAccesses: [] }, { signal });
      await client.initializeStorageDocument(roomId, document, { signal });
    }
    remember(roomId);
    return "filled";
  } catch (err) {
    if (statusOf(err) === 409) {
      remember(roomId);
      return "already";
    }
    console.warn(`[liveblocks] couldn't fill ${roomId} from the saved map; its first tab will`, err);
    return "failed";
  }
}
