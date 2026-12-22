import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { createClient, type Json } from "@liveblocks/client";
import { liveblocks, type WithLiveblocks } from "@liveblocks/zustand";

import type { MindmapNode, MindmapEdge } from "@/types/mindmap";
import { shareTokenRef } from "@/lib/liveblocks/collab-state";
import { guestId } from "@/lib/liveblocks/guest-id";

// The presence generic passed to WithLiveblocks below — gives `liveblocks.others[].presence`
// proper types instead of falling back to a generic JSON-object shape. The index
// signature is required to satisfy Liveblocks' JsonObject constraint.
export interface MindmapPresence {
  name: string;
  color: string;
  selectedNodeId: string | null;
  [key: string]: Json | undefined;
}

interface LiveblocksState {
  // Storage-synced (see storageMapping below) — the live, CRDT-merged copy of the
  // canvas while a room is active. editor-store.ts stays the single source of truth
  // for everything else (selection, editing, undo); only nodes/edges cross the bridge.
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  setContent: (nodes: MindmapNode[], edges: MindmapEdge[]) => void;
  // The map's title, synced the same way (3w-2): a rename in one tab reaches the
  // others — and whichever tab saves (only one tab in a room does). "" until known.
  title: string;
  setTitle: (title: string) => void;
  // Which saved copy of the map the room's copy matches — its updatedAt (3w-1b,
  // lib/liveblocks/room-saved-at.ts). Null until known (a room from before it was kept).
  savedAt: string | null;
  setSavedAt: (savedAt: string) => void;

  // Presence-synced (see presenceMapping below) — this client's own broadcast state,
  // used to render remote-collaborator selection rings and the avatar stack. Assigned
  // once per tab in liveblocks-room-provider.tsx, not read back from other stores.
  name: string;
  color: string;
  selectedNodeId: string | null;
  setSelectedNodeId: (id: string | null) => void;
}

// What a tab sends to enter a room: a share-link visitor adds their link, and which
// browser this is (3w-4 — guest-id.ts), so two visitors on one link are two people.
export function roomSignInBody(room: string | undefined, shareToken: string | null) {
  return shareToken ? { room, token: shareToken, guest: guestId() } : { room };
}

const client = createClient({
  authEndpoint: async (room) => {
    const res = await fetch("/api/liveblocks-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(roomSignInBody(room, shareTokenRef.current)),
    });
    if (!res.ok) throw new Error(`Liveblocks auth failed: ${res.status}`);
    return res.json();
  },
});

// A single store, wrapped by @liveblocks/zustand's middleware — both storage sync
// (nodes/edges) and presence (name/color/selectedNodeId, plus the `others` this
// middleware exposes for free on `.liveblocks.others`) go through it. There's no need
// for a separate presence mechanism: the middleware already tracks connected peers
// reactively, so a second library for that would add a dependency without adding
// capability. subscribeWithSelector wraps it too (same pattern as editor-store.ts) so
// liveblocks-bridge.tsx can subscribe to just nodes/edges rather than the whole store —
// safe to compose here since this is a brand-new store with no existing middleware or
// test coverage to risk, unlike editor-store.ts (see the plan's note on why the bridge
// exists as a separate store in the first place).
export const useLiveblocksStore = create<WithLiveblocks<LiveblocksState, MindmapPresence>>()(
  subscribeWithSelector(
    liveblocks(
      (set) => ({
        nodes: [],
        edges: [],
        setContent: (nodes, edges) => set({ nodes, edges }),
        title: "",
        setTitle: (title) => set({ title }),
        savedAt: null,
        setSavedAt: (savedAt) => set({ savedAt }),

        name: "",
        color: "",
        selectedNodeId: null,
        setSelectedNodeId: (id) => set({ selectedNodeId: id }),
      }),
      {
        client,
        storageMapping: { nodes: true, edges: true, title: true, savedAt: true },
        presenceMapping: { name: true, color: true, selectedNodeId: true },
      },
    ),
  ),
);
