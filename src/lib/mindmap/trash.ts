import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { storage, type StorageAdapter } from "@/lib/storage";
import { TRASH_RETENTION_MS } from "@/lib/mindmap/trash-days";

// Recently Deleted (2a-13). Deleting a map only marks it (Mindmap.deletedAt); it then
// shows nowhere but the Recently Deleted list — not in the editor, share links, live
// collaboration or exports — until it's restored, deleted for good, or 30 days pass.

const PURGE_INTERVAL_MS = 60 * 60 * 1000;
const lastPurgeAt = new Map<string, number>();

type TrashDb = Pick<PrismaClient, "mindmap" | "attachment">;

/**
 * Removes a map for good: the row (its versions, share links, file rows and tag links
 * go with it), then its stored files. Row first, like the attachment purge: a leftover
 * file is harmless, a map pointing at a missing file isn't. Returns false if the map
 * was already gone.
 */
export async function deleteMindmapForever(
  mindmapId: string,
  { db = prisma, store = storage }: { db?: TrashDb; store?: StorageAdapter } = {},
): Promise<boolean> {
  const files = await db.attachment.findMany({ where: { mindmapId }, select: { id: true } });
  const deleted = await db.mindmap.deleteMany({ where: { id: mindmapId } });
  if (deleted.count === 0) return false;
  for (const f of files) await store.delete(f.id).catch(() => undefined);
  return true;
}

/**
 * Lazily removes this owner's maps that have been in Recently Deleted for 30 days.
 * Runs at most hourly per owner, after the dashboard renders. Returns how many went.
 */
export async function purgeExpiredTrash(
  ownerId: string,
  { db = prisma, store = storage, now = Date.now() }: { db?: TrashDb; store?: StorageAdapter; now?: number } = {},
): Promise<number> {
  const last = lastPurgeAt.get(ownerId);
  if (last !== undefined && now - last < PURGE_INTERVAL_MS) return 0;
  lastPurgeAt.set(ownerId, now);

  const expired = await db.mindmap.findMany({
    where: { ownerId, deletedAt: { lt: new Date(now - TRASH_RETENTION_MS) } },
    select: { id: true },
  });
  let removed = 0;
  for (const m of expired) {
    if (await deleteMindmapForever(m.id, { db, store }).catch(() => false)) removed += 1;
  }
  return removed;
}

/** Tests only: forget when each owner was last purged. */
export function resetTrashPurgeThrottle() {
  lastPurgeAt.clear();
}
