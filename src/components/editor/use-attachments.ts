import { useEffect } from "react";

import { useEditorStore } from "@/store/editor-store";
import { ATTACHMENT_RETRY_DELAYS_MS, ideasMissingAttachments } from "@/lib/mindmap/missing-attachments";
import type { AttachmentRecord } from "@/types/mindmap";

// Fetches every attachment for the whole mindmap once (no nodeId filter) so any node
// can cheaply show its own thumbnail, and the inspector panel doesn't need its own
// per-node fetch. Re-runs on mindmapId change (a fresh navigation), matching the
// pattern of the shell's own loadMindmap/initAutosave effects.
//
// After that (3w-2): an image or file idea that arrives without its record — added by a
// collaborator, live through the room — fetches the list again, a little later (its
// upload may still be on its way), a few times at most.
export function useFetchAttachments(endpoint: string, mindmapId: string) {
  const setAttachments = useEditorStore((s) => s.setAttachments);

  useEffect(() => {
    let active = true;
    const fetchList = (): Promise<AttachmentRecord[] | null> =>
      fetch(`${endpoint}/attachments`)
        .then((res) => (res.ok ? res.json() : { attachments: [] }))
        .then((data: { attachments?: AttachmentRecord[] }) =>
          // The server always stores the owner-authenticated download path (see
          // lib/mindmap/attachments.ts's own comment on this), which 401s for a
          // logged-out share-link visitor. Rewritten here to whichever endpoint this
          // request actually came from — /api/mindmaps/{id} for the owner, or the
          // token-scoped /api/shared/{token} route, which has its own matching
          // attachments/{id} download handler — so every consumer (this node's
          // thumbnail, the inspector panel's file links) can just use `url` as-is
          // without needing to know which context it's rendering in.
          (data.attachments ?? []).map((a) => ({ ...a, url: `${endpoint}/attachments/${a.id}` })),
        )
        .catch(() => null);

    // Fetches so far, per idea still missing its record.
    const tries = new Map<string, number>();
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const checkMissing = () => {
      if (!active || !ready || timer) return;
      const { nodes, attachments } = useEditorStore.getState();
      const missing = ideasMissingAttachments(nodes, attachments).filter((id) => (tries.get(id) ?? 0) < ATTACHMENT_RETRY_DELAYS_MS.length);
      if (missing.length === 0) return;
      const round = Math.min(...missing.map((id) => tries.get(id) ?? 0));
      timer = setTimeout(async () => {
        for (const id of missing) tries.set(id, (tries.get(id) ?? 0) + 1);
        const list = await fetchList();
        timer = null;
        if (!active) return;
        if (list) {
          // Only adds what's new: a record this tab added meanwhile (its own upload,
          // finishing while this was asked for) isn't dropped.
          const have = new Set(useEditorStore.getState().attachments.map((a) => a.id));
          const added = list.filter((a) => !have.has(a.id));
          if (added.length > 0) setAttachments([...useEditorStore.getState().attachments, ...added]);
        }
        checkMissing();
      }, ATTACHMENT_RETRY_DELAYS_MS[round]);
    };

    fetchList().then((list) => {
      if (!active) return;
      setAttachments(list ?? []);
      ready = true;
      checkMissing();
    });
    const unsubscribe = useEditorStore.subscribe((s) => s.nodes, checkMissing);

    return () => {
      active = false;
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
    // Intentionally scoped to mindmapId, not endpoint — see mindmap-editor-shell.tsx's
    // own loadMindmap effect for the same reasoning (endpoint is derived from it and
    // share tokens don't change mid-session).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mindmapId]);
}
