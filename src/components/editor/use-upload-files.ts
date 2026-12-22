"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import { getLastCanvasPoint } from "@/lib/mindmap/canvas-cursor";
import type { AttachmentRecord } from "@/types/mindmap";

// Every way a file gets into a map — Insert ▸ File, the inspector's Attach, paste and
// drop — goes through here, so they all check size first, say what failed, and never
// leave an empty card behind.

/** Same limit as the server's (lib/mindmap/attachments.ts, MAX_ATTACHMENT_BYTES). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// A batch of files lands as a grid, not stacked on one spot.
const GRID_COLUMNS = 3;
const GRID_GAP_X = 280;
const GRID_GAP_Y = 220;

function tooLarge(file: File): boolean {
  if (file.size <= MAX_UPLOAD_BYTES) return false;
  toast.error(`"${file.name}" is too large (max 10MB).`);
  return true;
}

/** Uploads one file to an idea; shows it on success, says so on failure. */
export async function uploadToNode(endpoint: string, nodeId: string, file: File): Promise<AttachmentRecord | null> {
  const formData = new FormData();
  formData.append("nodeId", nodeId);
  formData.append("file", file);
  try {
    const res = await fetch(`${endpoint}/attachments`, { method: "POST", body: formData });
    if (!res.ok) {
      if (res.status === 429) {
        // A share link's allowance for new files (3w-5b): one message for the whole drop.
        toast.error("Too many files at once. Wait a few minutes, then add the rest again.", { id: "upload-rate-limited" });
      } else {
        toast.error(res.status === 413 ? `"${file.name}" is too large (max 10MB).` : `Couldn't upload "${file.name}".`);
      }
      return null;
    }
    const data = (await res.json()) as { attachment: AttachmentRecord };
    // Endpoint-scoped address: the server returns the owner's path, which a
    // share-link visitor can't use.
    const record = { ...data.attachment, url: `${endpoint}/attachments/${data.attachment.id}` };
    useEditorStore.getState().addAttachment(record);
    return record;
  } catch {
    toast.error(`Couldn't upload "${file.name}".`);
    return null;
  }
}

/**
 * New picture/file cards on the canvas, one per file, in a grid starting at `base`
 * (else the pointer). Each card shows at once and fills in when its upload lands; a
 * failed upload takes its empty card away again.
 */
export async function placeFilesOnCanvas(endpoint: string, files: File[], base?: { x: number; y: number } | null) {
  const start = base ?? getLastCanvasPoint();
  const ok = files.filter((f) => !tooLarge(f));
  await Promise.all(
    ok.map(async (file, i) => {
      const at = start
        ? { x: start.x + (i % GRID_COLUMNS) * GRID_GAP_X, y: start.y + Math.floor(i / GRID_COLUMNS) * GRID_GAP_Y }
        : undefined;
      const nodeId = useEditorStore.getState().addFileNode(file.name, file.type.startsWith("image/"), at);
      if (!nodeId) return;
      const uploaded = await uploadToNode(endpoint, nodeId, file);
      if (!uploaded) useEditorStore.getState().deleteNodeAndSubtree(nodeId);
    }),
  );
}

/** For buttons that upload: the same actions plus a busy flag for a spinner. */
export function useUploadFiles(endpoint: string) {
  const [uploading, setUploading] = useState(false);

  async function busy(work: () => Promise<unknown>) {
    setUploading(true);
    try {
      await work();
    } finally {
      setUploading(false);
    }
  }

  return {
    uploading,
    placeFiles: (files: File[], base?: { x: number; y: number }) => busy(() => placeFilesOnCanvas(endpoint, files, base)),
    attachFiles: (nodeId: string, files: File[]) =>
      busy(() => Promise.all(files.filter((f) => !tooLarge(f)).map((f) => uploadToNode(endpoint, nodeId, f)))),
  };
}
