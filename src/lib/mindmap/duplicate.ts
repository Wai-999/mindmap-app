import type { Mindmap, PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { storage, type StorageAdapter } from "@/lib/storage";
import { copyAttachment } from "@/lib/mindmap/attachments";
import { decodeContent } from "@/lib/mindmap/content-codec";

type DuplicateDb = Pick<PrismaClient, "mindmap" | "attachment" | "tag">;

/**
 * "Duplicate" on the dashboard: a full, independent copy — same folder and tags, and
 * its own copies of the files on its nodes (so deleting either map's images can't
 * affect the other). All or nothing: if a file can't be copied, the new map and the
 * files already copied are removed and the error is re-thrown.
 */
export async function duplicateMindmap(
  source: Mindmap,
  ownerId: string,
  { db = prisma, store = storage }: { db?: DuplicateDb; store?: StorageAdapter } = {},
): Promise<{ id: string }> {
  const tags = await db.tag.findMany({
    where: { ownerId, mindmaps: { some: { id: source.id } } },
    select: { id: true },
  });
  const copy = await db.mindmap.create({
    data: {
      title: `${source.title} (copy)`,
      content: source.content,
      thumbnail: source.thumbnail,
      ownerId,
      folderId: source.folderId,
      ...(tags.length > 0 ? { tags: { connect: tags.map((t) => ({ id: t.id })) } } : {}),
    },
  });

  // Only files whose node is on the map now: older ones belong to versions, which
  // the copy doesn't have.
  let nodeIds: Set<string> | null = null;
  try {
    nodeIds = new Set(decodeContent(source.content).nodes.map((n) => n.id));
  } catch {
    nodeIds = null; // unreadable content: copy every file rather than lose any
  }
  const attachments = await db.attachment.findMany({ where: { mindmapId: source.id }, orderBy: { createdAt: "asc" } });
  const copied: string[] = [];
  try {
    for (const a of attachments) {
      if (nodeIds && !nodeIds.has(a.nodeId)) continue;
      const c = await copyAttachment(a, { mindmapId: copy.id }, { db, store });
      copied.push(c.id);
    }
  } catch (err) {
    await Promise.all(copied.map((id) => store.delete(id).catch(() => undefined)));
    // Attachment rows go with the map (onDelete: Cascade).
    await db.mindmap.delete({ where: { id: copy.id } }).catch(() => undefined);
    throw err;
  }
  return { id: copy.id };
}
