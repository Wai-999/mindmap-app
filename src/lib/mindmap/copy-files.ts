import { useEditorStore } from "@/store/editor-store";
import type { AttachmentRecord } from "@/types/mindmap";

const BATCH = 100;

/**
 * Asks the server to copy pictures/files for pasted or duplicated ideas, then shows
 * them. `endpoint` is the map's API base (owner or share-link route). Returns how
 * many could not be copied (another person's map, a file that's gone, offline…).
 */
export async function copyFilesInto(
  endpoint: string,
  sourceMindmapId: string | null,
  copies: { attachmentId: string; nodeId: string }[],
): Promise<number> {
  let failed = 0;
  for (let i = 0; i < copies.length; i += BATCH) {
    const items = copies.slice(i, i + BATCH);
    try {
      const res = await fetch(`${endpoint}/attachments/copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(sourceMindmapId ? { sourceMindmapId } : {}), items }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { attachments: AttachmentRecord[] };
      const add = useEditorStore.getState().addAttachment;
      for (const a of data.attachments) add({ ...a, url: `${endpoint}/attachments/${a.id}` });
      failed += items.length - data.attachments.length;
    } catch {
      failed += items.length;
    }
  }
  return failed;
}
