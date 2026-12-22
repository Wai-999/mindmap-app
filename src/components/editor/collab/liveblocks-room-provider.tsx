"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { useEditorStore } from "@/store/editor-store";
import { useLiveblocksStore } from "@/store/liveblocks-store";
import { isElectedSaver, writerConnectionIds } from "@/lib/liveblocks/elect-saver";
import { roomActiveRef, isElectedSaverRef, shareTokenRef } from "@/lib/liveblocks/collab-state";
import { NODE_COLORS } from "@/lib/mindmap/defaults";
import { LiveblocksBridge } from "@/components/editor/collab/liveblocks-bridge";
import { mindmapRoomId } from "@/lib/liveblocks/room-id";
import { isShareLinksChanged } from "@/lib/liveblocks/share-links-changed";
import { saveHeldBackEdits } from "@/store/autosave";

interface LiveblocksRoomProviderProps {
  mindmapId: string;
  userName: string;
  // Present only for a logged-out share-link visitor — forwarded to /api/liveblocks-auth
  // alongside the room id, since that visitor has no session to derive identity from.
  shareToken?: string;
  // False for a VIEW-only share-link visitor — forwarded to LiveblocksBridge, which
  // then never attempts to write to Storage on their behalf. The room's own
  // READ_ACCESS grant (decided server-side in /api/liveblocks-auth) is what actually
  // enforces this; this flag just keeps the client honest about it too.
  canWrite?: boolean;
  children: ReactNode;
}

// Only ever mounted when Liveblocks is configured for this deployment (see the boolean
// prop threaded down from the server-rendered mindmap/shared pages) — everything here,
// and everything inside LiveblocksBridge, only exists while this component is mounted,
// which is exactly how the app degrades to today's solo behavior when collaboration
// isn't enabled: by simply never mounting this tree at all.
export function LiveblocksRoomProvider({
  mindmapId,
  userName,
  shareToken,
  canWrite = true,
  children,
}: LiveblocksRoomProviderProps) {
  // Shown only by tabs of an older version: each person's colour is now worked out from
  // their id by whoever shows it (lib/liveblocks/collaborator.ts, 3w-4).
  const colorRef = useRef<string>(NODE_COLORS[Math.floor(Math.random() * NODE_COLORS.length)]);
  const roomId = mindmapRoomId(mindmapId);
  // The room is entered — and the bridge seeds it — only once the editor holds THIS map.
  // The shell loads it in its own effect, which React runs after this component's and
  // the bridge's (parent after child); entering earlier seeded a new room with whatever
  // the editor held then — nothing on a fresh page, the previous map after moving
  // between maps — and every other tab applied that and saved it: a map emptied, or
  // overwritten with another map (found by the two-tab e2e, also on main).
  const loaded = useEditorStore((s) => s.mindmapId === mindmapId);

  useEffect(() => {
    if (!loaded) return;
    shareTokenRef.current = shareToken ?? null;

    // Presence fields must be set before enterRoom, since it captures `initialPresence`
    // from the store's state at that exact moment.
    useLiveblocksStore.setState({ name: userName, color: colorRef.current });
    // Not carried from the previous room: a room without a stamp is filled with "unknown",
    // never with another map's (3w-1b).
    useLiveblocksStore.setState({ savedAt: null });

    // LiveblocksBridge is rendered as this component's child below (only once `loaded`),
    // so its own mount effect (which seeds liveblocks-store's nodes/edges from
    // editor-store, now holding this map) runs before this one, per React's
    // child-before-parent effect ordering — by the time enterRoom reconciles Storage,
    // this map's content is in place if the room is empty.
    //
    // @liveblocks/zustand's own .d.ts claims enterRoom(roomId) returns a cleanup
    // function, but the actual shipped implementation (verified by reading the
    // compiled source directly) returns nothing — leaving is done via the separate
    // liveblocks.leaveRoom() method instead. Trusting the type here caused a real
    // runtime crash ("leaveRoom is not a function") caught while testing against a
    // live Liveblocks project, not just types.
    useLiveblocksStore.getState().liveblocks.enterRoom(roomId);
    roomActiveRef.current = true;

    isElectedSaverRef.current = () => {
      const state = useLiveblocksStore.getState();
      const self = state.liveblocks.room?.getSelf();
      if (!self) return true;
      return isElectedSaver(self.connectionId, writerConnectionIds(state.liveblocks.others));
    };

    // Someone left (or lost the right to write): if that makes this tab the saving tab,
    // it saves what it left to the one before (3w-3).
    const unsubOthers = useLiveblocksStore.subscribe((state, prev) => {
      if (state.liveblocks.others === prev.liveblocks.others) return;
      if (isElectedSaverRef.current()) saveHeldBackEdits();
    });
    // The map's share links changed (sent by the server — share-links-changed.ts); a
    // visitor's page checks its own link (use-share-access-watch.ts). Owners ignore it.
    const unsubEvents = useLiveblocksStore.getState().liveblocks.room?.subscribe("event", ({ event }) => {
      if (isShareLinksChanged(event)) window.dispatchEvent(new Event("mindmap:share-links-changed"));
    });

    return () => {
      unsubOthers();
      unsubEvents?.();
      useLiveblocksStore.getState().liveblocks.leaveRoom();
      roomActiveRef.current = false;
      isElectedSaverRef.current = () => true;
      shareTokenRef.current = null;
    };
  }, [roomId, userName, shareToken, loaded]);

  // One-directional: broadcast this tab's local selection as presence. Remote
  // selections are read back via liveblocks.others, not written here.
  useEffect(() => {
    return useEditorStore.subscribe(
      (s) => s.selectedNodeId,
      (id) => useLiveblocksStore.getState().setSelectedNodeId(id),
    );
  }, []);

  return (
    <>
      {loaded && <LiveblocksBridge canWrite={canWrite} />}
      {children}
    </>
  );
}
