import JSZip from "jszip";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { storage, type StorageAdapter } from "@/lib/storage";
import { decodeContent, encodeContent } from "@/lib/mindmap/content-codec";
import { MAX_ATTACHMENT_BYTES } from "@/lib/mindmap/attachments";
import { exportToJson } from "@/lib/export/to-json";
import { parseJsonImport } from "@/lib/export/from-json";
import { slugifyFilename } from "@/lib/export/download";

// "Export all maps" / "Import maps" (dashboard account menu). One zip holds every map
// as the same <title>.mindmap.json the single-map JSON export writes (so any one of
// them also opens through the normal Import dialog), the files on their nodes, and a
// manifest with folders and tags. Importing always creates NEW maps — it never
// overwrites or merges into an existing one.

export const LIBRARY_FORMAT = "mindmap-library";
const MAX_MAP_JSON_BYTES = 20 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const MAX_MAPS = 1000;

const manifestSchema = z.object({
  format: z.literal(LIBRARY_FORMAT),
  version: z.literal(1),
  maps: z
    .array(
      z.object({
        title: z.string().max(500),
        file: z.string().max(500),
        folder: z.string().max(200).nullable().optional(),
        tags: z.array(z.string().max(200)).max(50).optional(),
        attachments: z
          .array(
            z.object({
              nodeId: z.string().max(200),
              name: z.string().max(500),
              mimeType: z.string().max(200),
              file: z.string().max(1000),
            }),
          )
          .max(2000)
          .optional(),
      }),
    )
    .max(MAX_MAPS),
});
export type LibraryManifest = z.infer<typeof manifestSchema>;

type LibraryDb = Pick<PrismaClient, "mindmap" | "attachment" | "folder" | "tag">;
interface Deps {
  db?: LibraryDb;
  store?: StorageAdapter;
}

function safeEntryName(name: string): string {
  return (name || "file").normalize("NFC").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 150);
}

/**
 * Builds the zip for every map the owner has (not those in Recently Deleted).
 * Unreadable maps are listed, not lost.
 */
export async function buildLibraryZip(ownerId: string, { db = prisma, store = storage }: Deps = {}): Promise<JSZip> {
  const maps = await db.mindmap.findMany({
    where: { ownerId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    include: { folder: { select: { name: true } }, tags: { select: { name: true } }, attachments: true },
  });
  const zip = new JSZip();
  const manifest: LibraryManifest & { exportedAt: string; unreadable: string[]; missingFiles: string[] } = {
    format: LIBRARY_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    maps: [],
    unreadable: [],
    missingFiles: [],
  };

  for (const map of maps) {
    const base = `${slugifyFilename(map.title)}-${map.id}`;
    let content;
    try {
      content = decodeContent(map.content);
    } catch {
      // Keep the stored text as-is so nothing is lost, but don't offer it for import.
      zip.file(`unreadable/${base}.txt`, map.content);
      manifest.unreadable.push(map.title);
      continue;
    }
    const file = `${base}.mindmap.json`;
    zip.file(file, exportToJson(map.title, content));

    const onMap = new Set(content.nodes.map((n) => n.id));
    const attachments = [];
    for (const a of map.attachments) {
      if (!onMap.has(a.nodeId)) continue; // kept only for version history, not part of the map now
      const entry = `attachments/${map.id}/${a.id}-${safeEntryName(a.name)}`;
      try {
        // Images and PDFs are already compressed: store, don't deflate again.
        zip.file(entry, await store.read(a.id), { compression: "STORE" });
      } catch {
        manifest.missingFiles.push(`${map.title}: ${a.name}`);
        continue;
      }
      attachments.push({ nodeId: a.nodeId, name: a.name, mimeType: a.mimeType, file: entry });
    }
    manifest.maps.push({ title: map.title, file, folder: map.folder?.name ?? null, tags: map.tags.map((t) => t.name), attachments });
  }

  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  return zip;
}

export class LibraryImportError extends Error {}

/** Reads one zip entry, refusing to inflate more than maxBytes (zip bombs). */
function readCapped(file: JSZip.JSZipObject, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const stream = file.nodeStream("nodebuffer");
    stream
      .on("data", (chunk: Buffer) => {
        if (done) return;
        total += chunk.length;
        if (total > maxBytes) {
          done = true;
          stream.pause();
          reject(new LibraryImportError(`"${file.name}" is too large`));
          return;
        }
        chunks.push(chunk);
      })
      .on("error", (err: Error) => {
        if (!done) {
          done = true;
          reject(err);
        }
      })
      .on("end", () => {
        if (!done) {
          done = true;
          resolve(Buffer.concat(chunks));
        }
      })
      .resume();
  });
}

function cleanName(name: string, max: number): string {
  return name.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, max);
}

export interface LibraryImportResult {
  imported: { id: string; title: string }[];
  failed: { title: string; reason: string }[];
}

/**
 * Imports a library zip (or any zip of .mindmap.json files) as NEW maps. Each map is
 * all or nothing: if one of its files can't be stored, that map is removed again and
 * reported, and the rest still import.
 */
export async function importLibraryZip(
  data: Buffer,
  ownerId: string,
  { db = prisma, store = storage }: Deps = {},
): Promise<LibraryImportResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new LibraryImportError("That file isn't a zip archive.");
  }

  let entries: LibraryManifest["maps"];
  const manifestFile = zip.file("manifest.json");
  if (manifestFile) {
    let parsed;
    try {
      parsed = manifestSchema.safeParse(JSON.parse((await readCapped(manifestFile, MAX_MANIFEST_BYTES)).toString("utf8")));
    } catch {
      throw new LibraryImportError("The archive's manifest can't be read.");
    }
    if (!parsed.success) throw new LibraryImportError("This archive wasn't made by Mindmap's Export all.");
    entries = parsed.data.maps;
  } else {
    entries = zip
      .file(/\.mindmap\.json$/i)
      .filter((f) => !f.name.startsWith("__MACOSX/"))
      .map((f) => ({ title: "", file: f.name }));
  }
  if (entries.length === 0) throw new LibraryImportError("No maps found in this archive.");
  if (entries.length > MAX_MAPS) throw new LibraryImportError(`At most ${MAX_MAPS} maps can be imported at once.`);

  const folderIds = new Map<string, string>();
  async function folderIdFor(name: string | null | undefined): Promise<string | null> {
    const clean = name ? cleanName(name, 100) : "";
    if (!clean) return null;
    if (!folderIds.has(clean)) {
      const existing = await db.folder.findFirst({ where: { ownerId, name: clean }, select: { id: true } });
      folderIds.set(clean, existing?.id ?? (await db.folder.create({ data: { ownerId, name: clean } })).id);
    }
    return folderIds.get(clean)!;
  }

  const result: LibraryImportResult = { imported: [], failed: [] };
  for (const entry of entries) {
    const label = entry.title || entry.file;
    const file = zip.file(entry.file);
    if (!file) {
      result.failed.push({ title: label, reason: "missing from the archive" });
      continue;
    }
    let parsed;
    try {
      parsed = parseJsonImport((await readCapped(file, MAX_MAP_JSON_BYTES)).toString("utf8"));
    } catch (err) {
      result.failed.push({ title: label, reason: err instanceof Error ? err.message : "unreadable" });
      continue;
    }
    const title = cleanName(entry.title || parsed.title || "Imported map", 200) || "Imported map";
    const tagNames = [...new Set((entry.tags ?? []).map((t) => cleanName(t, 50)).filter(Boolean))];

    const created = await db.mindmap.create({
      data: {
        title,
        content: encodeContent(parsed.content),
        ownerId,
        folderId: await folderIdFor(entry.folder),
        ...(tagNames.length > 0
          ? {
              tags: {
                connectOrCreate: tagNames.map((name) => ({
                  where: { ownerId_name: { ownerId, name } },
                  create: { ownerId, name },
                })),
              },
            }
          : {}),
      },
    });

    const onMap = new Set(parsed.content.nodes.map((n) => n.id));
    const stored: string[] = [];
    try {
      for (const a of entry.attachments ?? []) {
        const zipped = zip.file(a.file);
        if (!zipped || !onMap.has(a.nodeId)) continue;
        const bytes = await readCapped(zipped, MAX_ATTACHMENT_BYTES);
        const row = await db.attachment.create({
          data: {
            mindmapId: created.id,
            nodeId: a.nodeId,
            name: cleanName(a.name, 255) || "file",
            size: bytes.length,
            mimeType: a.mimeType || "application/octet-stream",
            url: "",
          },
        });
        stored.push(row.id);
        await store.save(row.id, bytes);
        await db.attachment.update({ where: { id: row.id }, data: { url: `/api/mindmaps/${created.id}/attachments/${row.id}` } });
      }
    } catch (err) {
      await Promise.all(stored.map((id) => store.delete(id).catch(() => undefined)));
      await db.mindmap.delete({ where: { id: created.id } }).catch(() => undefined);
      result.failed.push({ title, reason: err instanceof Error ? err.message : "a file couldn't be stored" });
      continue;
    }
    result.imported.push({ id: created.id, title });
  }
  return result;
}
