import type { Attachment, PrismaClient } from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { storage, type StorageAdapter } from "@/lib/storage";
import { decodeContent } from "@/lib/mindmap/content-codec";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10MB

// MIME types considered safe to render inline in a browser tab. "Add file" still
// accepts any file type on upload (an intentional feature, not a bug) — this
// allowlist only controls how a download route serves a file back, which is the
// actual attack surface: an uploaded .html/.svg opened via direct navigation to
// its attachment URL would otherwise execute as a same-origin page (stored XSS).
// Anything not on this list downloads instead of rendering (see the download
// routes), which doesn't affect using an uploaded image as a node's <img> src —
// browsers don't apply Content-Disposition to subresource loads, only to
// navigations.
const INLINE_SAFE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
]);

export function isInlineSafeMimeType(mimeType: string): boolean {
  return INLINE_SAFE_MIME_TYPES.has(mimeType);
}

// Content-Disposition for an attachment download. `filename=` must be plain ASCII
// (older clients); the real Unicode name goes in RFC 6266 / RFC 5987 `filename*`,
// which every current browser prefers. The old header put percent-encoding inside
// `filename="…"`, so a Burmese file downloaded as "%E1%80%84…".
export function contentDisposition(type: "inline" | "attachment", name: string): string {
  const normalized = (name || "file").normalize("NFC");
  const asciiFallback =
    normalized
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_")
      .trim() || "file";
  const encoded = encodeURIComponent(normalized).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export interface UploadAttachmentInput {
  mindmapId: string;
  nodeId: string;
  file: File;
}

export type UploadAttachmentResult =
  | { ok: true; attachment: Attachment }
  | { ok: false; status: number; error: string };

// Shared by the owner and share-link upload routes — both need identical
// validation/storage/DB semantics, just reached through different auth models.
export async function uploadAttachment(input: UploadAttachmentInput): Promise<UploadAttachmentResult> {
  if (input.file.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, status: 413, error: "File too large (max 10MB)" };
  }

  const created = await prisma.attachment.create({
    data: {
      mindmapId: input.mindmapId,
      nodeId: input.nodeId,
      name: input.file.name || "Untitled file",
      size: input.file.size,
      mimeType: input.file.type || "application/octet-stream",
      url: "", // filled in immediately below, once the row's own id is known
    },
  });

  const buffer = Buffer.from(await input.file.arrayBuffer());
  await storage.save(created.id, buffer);

  // The owner-path download route — always valid from the editor, which is also the
  // only place that needs a bare fetchable URL (e.g. Phase 14's PPTX image export).
  // The shared viewer constructs its own token-scoped download URL client-side rather
  // than relying on this one, since a share visitor can't authenticate against it.
  const url = `/api/mindmaps/${input.mindmapId}/attachments/${created.id}`;
  return { ok: true, attachment: await prisma.attachment.update({ where: { id: created.id }, data: { url } }) };
}

// Shared by the owner and share-link delete routes (an explicit "remove file").
// Removing a node does NOT delete its files any more — see purgeUnreferencedAttachments.
export async function deleteAttachment(attachment: Attachment): Promise<void> {
  await storage.delete(attachment.id);
  await prisma.attachment.delete({ where: { id: attachment.id } });
}

type AttachmentDb = Pick<PrismaClient, "attachment">;

/**
 * Copies one attachment (row + stored file) onto another map, e.g. when a map is
 * duplicated. The copy gets its own id, file and download URL. If anything fails
 * part-way, the partial copy is removed and the error is re-thrown.
 */
export async function copyAttachment(
  source: Attachment,
  target: { mindmapId: string; nodeId?: string },
  { db = prisma, store = storage }: { db?: AttachmentDb; store?: StorageAdapter } = {},
): Promise<Attachment> {
  const created = await db.attachment.create({
    data: {
      mindmapId: target.mindmapId,
      nodeId: target.nodeId ?? source.nodeId,
      name: source.name,
      size: source.size,
      mimeType: source.mimeType,
      url: "",
    },
  });
  try {
    await store.save(created.id, await store.read(source.id));
    return await db.attachment.update({
      where: { id: created.id },
      data: { url: `/api/mindmaps/${target.mindmapId}/attachments/${created.id}` },
    });
  } catch (err) {
    await store.delete(created.id).catch(() => undefined);
    await db.attachment.delete({ where: { id: created.id } }).catch(() => undefined);
    throw err;
  }
}

export const copyAttachmentsSchema = z.object({
  // The map the files were copied from (defaults to the target map).
  sourceMindmapId: z.string().max(100).optional(),
  items: z
    .array(z.object({ attachmentId: z.string().max(100), nodeId: z.string().min(1).max(100) }))
    .min(1)
    .max(200),
});

/**
 * Pasted / duplicated ideas get their own copies of their pictures and files (2a-11).
 * Only files that belong to one of `allowedSourceIds` are copied — the caller decides
 * which maps the requester may read (same map, or the owner's own maps). Files that
 * fail to copy are skipped; the rest still go through.
 */
export async function copyAttachmentsInto(
  targetMindmapId: string,
  allowedSourceIds: string[],
  items: { attachmentId: string; nodeId: string }[],
  deps: { db?: AttachmentDb; store?: StorageAdapter } = {},
): Promise<Attachment[]> {
  const db = deps.db ?? prisma;
  const sources = await db.attachment.findMany({
    where: { id: { in: items.map((i) => i.attachmentId) }, mindmapId: { in: allowedSourceIds } },
  });
  const byId = new Map(sources.map((a) => [a.id, a]));
  const copies: Attachment[] = [];
  for (const item of items) {
    const source = byId.get(item.attachmentId);
    if (!source) continue;
    try {
      copies.push(await copyAttachment(source, { mindmapId: targetMindmapId, nodeId: item.nodeId }, deps));
    } catch {
      // A missing stored file shouldn't stop the others.
    }
  }
  return copies;
}

// Files are kept for a day after their upload AND after the map's last edit:
// an upload's row exists before the save that adds its node lands, and an open
// editor can still undo a node deletion for as long as it stays open.
export const ATTACHMENT_PURGE_GRACE_MS = 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 60 * 60 * 1000;
const lastPurgeAt = new Map<string, number>();

type PurgeDb = Pick<PrismaClient, "attachment" | "mindmap" | "mindmapVersion">;

function nodeIdsOf(raw: string): Set<string> {
  return new Set(decodeContent(raw).nodes.map((n) => n.id));
}

/**
 * Lazily removes files nobody can get back: attachments whose node is in neither the
 * map's current content nor any version it still keeps. Deleting a node therefore
 * no longer deletes its image at the next save, so undo and version restore bring
 * the image back too. Runs at most hourly per owner (after the dashboard renders).
 * Conservative: a map whose content or any version can't be read is skipped.
 * Returns how many attachments were removed.
 */
export async function purgeUnreferencedAttachments(
  ownerId: string,
  { db = prisma, store = storage, now = Date.now() }: { db?: PurgeDb; store?: StorageAdapter; now?: number } = {},
): Promise<number> {
  const last = lastPurgeAt.get(ownerId);
  if (last !== undefined && now - last < PURGE_INTERVAL_MS) return 0;
  lastPurgeAt.set(ownerId, now);

  const cutoff = new Date(now - ATTACHMENT_PURGE_GRACE_MS);
  const candidates = await db.attachment.findMany({
    where: { createdAt: { lt: cutoff }, mindmap: { ownerId, updatedAt: { lt: cutoff } } },
    select: { id: true, mindmapId: true, nodeId: true },
  });
  const byMap = new Map<string, typeof candidates>();
  for (const c of candidates) byMap.set(c.mindmapId, [...(byMap.get(c.mindmapId) ?? []), c]);

  let removed = 0;
  for (const [mindmapId, attachments] of byMap) {
    let unreferenced: typeof candidates;
    try {
      const map = await db.mindmap.findUnique({ where: { id: mindmapId }, select: { content: true } });
      if (!map) continue;
      const current = nodeIdsOf(map.content);
      unreferenced = attachments.filter((a) => !current.has(a.nodeId));
      if (unreferenced.length === 0) continue;
      const versions = await db.mindmapVersion.findMany({ where: { mindmapId }, select: { content: true } });
      for (const v of versions) {
        const ids = nodeIdsOf(v.content);
        unreferenced = unreferenced.filter((a) => !ids.has(a.nodeId));
      }
    } catch {
      continue; // unreadable content or version: keep everything for this map
    }
    for (const a of unreferenced) {
      // Row first: a leftover file is harmless, a row pointing at a missing file isn't.
      const deleted = await db.attachment.deleteMany({ where: { id: a.id } }).catch(() => ({ count: 0 }));
      if (deleted.count === 0) continue;
      await store.delete(a.id).catch(() => undefined);
      removed += 1;
    }
  }
  return removed;
}

/** Tests only: forget when each owner was last purged. */
export function resetAttachmentPurgeThrottle() {
  lastPurgeAt.clear();
}
