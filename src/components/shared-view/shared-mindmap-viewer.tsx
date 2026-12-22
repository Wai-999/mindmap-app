"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ReactFlowProvider } from "@xyflow/react";

import { useEditorStore } from "@/store/editor-store";
import { initAutosave } from "@/store/autosave";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useClipboard } from "@/components/editor/keyboard/use-clipboard";
import { useSaveBlockedNotice } from "@/components/editor/use-save-blocked-notice";
import { useFetchAttachments } from "@/components/editor/use-attachments";
import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { FloatingToolbar } from "@/components/editor/toolbar/floating-toolbar";
import { NodeInspectorPanel } from "@/components/editor/inspector/node-inspector-panel";
import { SharedViewBanner } from "@/components/shared-view/shared-view-banner";
import { CollabStatusBanner } from "@/components/editor/collab/collab-status-banner";
import { ConnectModeBanner } from "@/components/editor/connect-mode-banner";
import { FindBar } from "@/components/editor/find/find-bar";
import { LiveblocksRoomProvider } from "@/components/editor/collab/liveblocks-room-provider";
import { useShareAccessWatch } from "@/components/shared-view/use-share-access-watch";
import { visitorName } from "@/lib/liveblocks/guest-id";
import type { MindmapContent } from "@/types/mindmap";
import type { SharePermission } from "@/types/share";
import { SectionBoundary } from "@/components/error/section-boundary";

interface SharedMindmapViewerProps {
  token: string;
  permission: SharePermission;
  // When the link stops working (null: never) — the open page follows it (3w-3).
  expiresAt?: string | null;
  mindmap: {
    id: string;
    title: string;
    content: MindmapContent;
    updatedAt: string;
  };
  liveblocksEnabled: boolean;
}

export function SharedMindmapViewer({
  token,
  permission,
  expiresAt = null,
  mindmap,
  liveblocksEnabled,
}: SharedMindmapViewerProps) {
  const loadMindmap = useEditorStore((s) => s.loadMindmap);
  const isEditable = permission === "EDIT";
  const endpoint = `/api/shared/${token}`;

  useEffect(() => {
    loadMindmap({
      id: mindmap.id,
      title: mindmap.title,
      nodes: mindmap.content.nodes,
      edges: mindmap.content.edges,
      updatedAt: mindmap.updatedAt,
      readOnly: !isEditable,
    });
    // Intentionally scoped to mindmap.id only — see mindmap-editor-shell.tsx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mindmap.id]);

  useEffect(() => {
    if (!isEditable) return;
    return initAutosave(endpoint);
  }, [isEditable, endpoint]);

  useEffect(() => {
    function handleConflict() {
      toast.error("This mindmap changed elsewhere", {
        description: "Reload to see the latest version before continuing.",
        action: { label: "Reload", onClick: () => window.location.reload() },
        duration: Infinity,
      });
    }
    window.addEventListener("mindmap:conflict", handleConflict);
    return () => window.removeEventListener("mindmap:conflict", handleConflict);
  }, []);
  useSaveBlockedNotice();
  useShareAccessWatch(token, permission, expiresAt);

  useKeyboardShortcuts(endpoint);
  useClipboard(endpoint);
  useFetchAttachments(endpoint, mindmap.id);

  // A logged-out visitor has no account name: "Guest 482", the same each visit from this
  // browser (3w-4 — guest-id.ts). Never shown in the page itself, so no server value needed.
  const [guestName] = useState(visitorName);

  const body = (
    <div className="flex h-svh flex-col">
      <SharedViewBanner title={mindmap.title} permission={permission} endpoint={endpoint} />
      <ReactFlowProvider>
        <div className="relative flex-1">
          <SectionBoundary name="The canvas" fallbackClassName="absolute inset-0">
            <MindmapCanvas endpoint={endpoint} />
          </SectionBoundary>
          <CollabStatusBanner />
          <ConnectModeBanner />
          <FindBar />
          {isEditable && <FloatingToolbar endpoint={endpoint} />}
          <SectionBoundary name="The details panel" fallbackClassName="absolute top-4 right-4 z-30 w-80 rounded-xl border shadow-elev-2">
            <NodeInspectorPanel endpoint={endpoint} />
          </SectionBoundary>
        </div>
      </ReactFlowProvider>
    </div>
  );

  if (!liveblocksEnabled) return body;

  return (
    <LiveblocksRoomProvider
      mindmapId={mindmap.id}
      userName={guestName}
      shareToken={token}
      canWrite={isEditable}
    >
      {body}
    </LiveblocksRoomProvider>
  );
}
