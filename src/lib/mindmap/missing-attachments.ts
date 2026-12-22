import type { AttachmentRecord, MindmapNode } from "@/types/mindmap";

// An image or file idea shows its upload from the attachments list, which a tab fetches
// once when the map opens. One that arrives later from a collaborator (live, through
// the room) has no record here yet: these are the ideas to fetch the list again for.
export function ideasMissingAttachments(nodes: MindmapNode[], attachments: AttachmentRecord[]): string[] {
  const have = new Set(attachments.map((a) => a.nodeId));
  return nodes.filter((n) => (n.data.imageOnly || n.data.fileOnly) && !have.has(n.id)).map((n) => n.id);
}

// Waits before each fetch for the same ideas: an upload still in flight when the idea
// arrives isn't listed yet, so the list is asked for again a little later, then given
// up on (an idea whose upload failed or was deleted never gets one).
export const ATTACHMENT_RETRY_DELAYS_MS = [800, 3000, 10_000] as const;
