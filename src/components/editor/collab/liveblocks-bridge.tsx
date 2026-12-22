"use client";

import { useEffect, useRef } from "react";

import { useEditorStore } from "@/store/editor-store";
import { useLiveblocksStore } from "@/store/liveblocks-store";
import { shouldApplyRemoteChange } from "@/lib/liveblocks/should-apply-remote-change";
import { mergeOnJoin, sameContent, type MapContent } from "@/lib/liveblocks/merge-on-join";
import { roomIsBehind } from "@/lib/liveblocks/room-saved-at";
import type { MindmapNode, MindmapEdge } from "@/types/mindmap";

function contentKey(nodes: MindmapNode[], edges: MindmapEdge[]): string {
  return JSON.stringify({ nodes, edges });
}

interface LiveblocksBridgeProps {
  // False for a VIEW-only share-link visitor: the room grants them READ_ACCESS only
  // (enforced server-side by /api/liveblocks-auth regardless of this flag), but the
  // bridge shouldn't even attempt to write on their behalf — editor-store's own
  // readOnly flag already blocks every local edit action for them, so there is
  // nothing legitimate to push outward, and not trying keeps this component's
  // behavior honest about what a read-only visitor's connection actually does.
  canWrite?: boolean;
}

// Keeps editor-store (the app's single source of truth for everything else) and
// liveblocks-store (the Liveblocks-synced copy of nodes/edges and the title) mirroring each
// other while a room is active. Renders nothing — pure effect component, mounted only
// when collaboration is enabled (see liveblocks-room-provider.tsx).
export function LiveblocksBridge({ canWrite = true }: LiveblocksBridgeProps) {
  const lastSyncedKey = useRef<string | null>(null);

  useEffect(() => {
    // What this tab and the room last agreed on: the starting point for edits made here
    // while the room was still loading (see the isStorageLoading subscription below).
    let base: MapContent = { nodes: [], edges: [] };
    const synced = (content: MapContent) => {
      base = content;
      lastSyncedKey.current = contentKey(content.nodes, content.edges);
    };
    const roomLoading = () => useLiveblocksStore.getState().liveblocks.isStorageLoading;
    const roomLoaded = () => {
      const { room, isStorageLoading } = useLiveblocksStore.getState().liveblocks;
      return Boolean(room) && !isStorageLoading;
    };
    // The same for the map's title (3w-2): what this tab and the room last agreed on.
    let baseTitle = useEditorStore.getState().title;

    if (canWrite) {
      // Seed liveblocks-store with whatever editor-store already has before either
      // subscription fires, so a first-to-join client seeds Storage with real content
      // instead of an empty canvas (see @liveblocks/zustand's reconcilePartially,
      // which only fills in keys Storage doesn't have yet).
      const initial = useEditorStore.getState();
      synced({ nodes: initial.nodes, edges: initial.edges });
      useLiveblocksStore.getState().setContent(initial.nodes, initial.edges);
      useLiveblocksStore.getState().setTitle(initial.title);
    }

    // Keyed off `revision`, not the raw node/edge content — same reasoning as
    // autosave.ts's own subscription. React Flow attaches incidental internal
    // metadata to node objects outside of any real edit (e.g. `measured` dimensions
    // once its ResizeObserver first measures a node), which changes `contentKey`'s
    // output without editor-store treating it as a meaningful edit (see
    // onNodesChange). Pushing on every such change let two tabs' unrelated
    // measurement updates race with and sometimes clobber each other's real edits in
    // Storage — caught only by testing against two genuinely connected clients.
    const unsubEditor = canWrite
      ? useEditorStore.subscribe(
          (s) => s.revision,
          () => {
            // While the room is still loading, an edit pushed now would be overwritten by
            // the room's copy the moment it arrives; it's merged in then instead.
            if (roomLoading()) return;
            const { nodes, edges } = useEditorStore.getState();
            const key = contentKey(nodes, edges);
            if (!shouldApplyRemoteChange(key, lastSyncedKey.current)) return;
            synced({ nodes, edges });
            useLiveblocksStore.getState().setContent(nodes, edges);
          },
        )
      : undefined;

    const unsubLiveblocks = useLiveblocksStore.subscribe(
      (s) => contentKey(s.nodes, s.edges),
      (key) => {
        // The room's first copy, arriving as it loads: merged once it has (below), not
        // applied over this tab's edits.
        if (roomLoading()) return;
        if (!shouldApplyRemoteChange(key, lastSyncedKey.current)) return;
        const { nodes, edges } = useLiveblocksStore.getState();
        synced({ nodes, edges });
        useEditorStore.getState().applyRemoteContent(nodes, edges);
      },
    );

    // A rename, either way — once the room has loaded (until then it's settled below).
    const unsubEditorTitle = canWrite
      ? useEditorStore.subscribe(
          (s) => s.title,
          (title) => {
            if (roomLoading() || !title || title === baseTitle) return;
            baseTitle = title;
            useLiveblocksStore.getState().setTitle(title);
          },
        )
      : undefined;
    const unsubRoomTitle = useLiveblocksStore.subscribe(
      (s) => s.title,
      (title) => {
        if (roomLoading() || !title || title === baseTitle) return;
        baseTitle = title;
        useEditorStore.getState().applyRemoteTitle(title);
      },
    );

    // Each save moves the room's stamp on to the copy just saved (never back): the room's
    // copy is that one, or newer (3w-1b — room-saved-at.ts).
    const unsubSaved = canWrite
      ? useEditorStore.subscribe(
          (s) => s.lastSyncedUpdatedAt,
          (savedAt) => {
            if (!savedAt || !roomLoaded()) return;
            const roomSavedAt = useLiveblocksStore.getState().savedAt;
            if (roomSavedAt && !roomIsBehind(roomSavedAt, savedAt)) return;
            useLiveblocksStore.getState().setSavedAt(savedAt);
          },
        )
      : undefined;

    // The room has loaded (or was left): what it holds, with this tab's own edits since
    // `base` laid on top — then both sides get the result.
    const unsubLoaded = useLiveblocksStore.subscribe(
      (s) => s.liveblocks.isStorageLoading,
      (loading, wasLoading) => {
        if (loading || !wasLoading) return;
        const room = useLiveblocksStore.getState();
        const editor = useEditorStore.getState();
        const theirs = { nodes: room.nodes, edges: room.edges };
        const mine = { nodes: editor.nodes, edges: editor.edges };
        // The map was saved since the room's copy, by a tab that wasn't in the room: the
        // saved copy is the map (and this tab's edits while it loaded go with it). Not
        // decided by who else is here: a newcomer only learns that after the room's copy
        // has arrived. A writer still here holds a copy older than what was saved — their
        // next save meets the saved map's version check (409), as any such clash does.
        const roomBehind = canWrite && roomIsBehind(room.savedAt, editor.lastSyncedUpdatedAt);
        const merged = !canWrite ? theirs : roomBehind ? mine : mergeOnJoin(base, mine, theirs);
        synced(merged);
        if (!sameContent(merged, editor)) editor.applyRemoteContent(merged.nodes, merged.edges);
        // (A view-only visitor's `merged` is the room's own copy: never written back.)
        if (!sameContent(merged, theirs)) room.setContent(merged.nodes, merged.edges);

        // The title: renamed here while it loaded → this tab's; else the room's (it's
        // the live one; an older room may not hold one yet → this tab's).
        const renamedHere = canWrite && (roomBehind || editor.title !== baseTitle);
        const title = renamedHere || !room.title ? editor.title : room.title;
        baseTitle = title;
        if (title !== editor.title) editor.applyRemoteTitle(title);
        if (canWrite && title !== room.title) room.setTitle(title);
        if (roomBehind) room.setSavedAt(editor.lastSyncedUpdatedAt!);
      },
    );

    return () => {
      unsubEditor?.();
      unsubLiveblocks();
      unsubEditorTitle?.();
      unsubRoomTitle();
      unsubLoaded();
      unsubSaved?.();
    };
  }, [canWrite]);

  return null;
}
