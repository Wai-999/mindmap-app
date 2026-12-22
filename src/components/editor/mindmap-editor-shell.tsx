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
import { EditorHeader } from "@/components/editor/editor-header";
import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { FloatingToolbar } from "@/components/editor/toolbar/floating-toolbar";
import { EmptyCanvasHint } from "@/components/editor/empty-canvas-hint";
import { FocusModeBanner } from "@/components/editor/focus-mode-banner";
import { ConnectModeBanner } from "@/components/editor/connect-mode-banner";
import { StructureRepairBanner } from "@/components/editor/structure-repair-banner";
import { FindBar } from "@/components/editor/find/find-bar";
import { CollabStatusBanner } from "@/components/editor/collab/collab-status-banner";
import { NodeInspectorPanel } from "@/components/editor/inspector/node-inspector-panel";
import { OutlineView } from "@/components/editor/outline/outline-view";
import { LiveblocksRoomProvider } from "@/components/editor/collab/liveblocks-room-provider";
import type { MindmapContent } from "@/types/mindmap";
import { SectionBoundary } from "@/components/error/section-boundary";
import { DesktopServerStatus } from "@/components/editor/desktop-server-status";

interface MindmapEditorShellProps {
  mindmap: {
    id: string;
    title: string;
    content: MindmapContent;
    updatedAt: string;
  };
  liveblocksEnabled: boolean;
  userName: string;
  // The desktop app's private local server (see EditorHeader).
  localOnly?: boolean;
}

export function MindmapEditorShell({
  mindmap,
  liveblocksEnabled,
  userName,
  localOnly = false,
}: MindmapEditorShellProps) {
  const loadMindmap = useEditorStore((s) => s.loadMindmap);

  useEffect(() => {
    loadMindmap({
      id: mindmap.id,
      title: mindmap.title,
      nodes: mindmap.content.nodes,
      edges: mindmap.content.edges,
      updatedAt: mindmap.updatedAt,
    });
    // Intentionally scoped to mindmap.id only — this should reset the canvas when
    // navigating to a different mindmap, not on every incidental prop re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mindmap.id]);

  useEffect(() => {
    return initAutosave(`/api/mindmaps/${mindmap.id}`);
  }, [mindmap.id]);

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

  useKeyboardShortcuts(`/api/mindmaps/${mindmap.id}`);
  useClipboard(`/api/mindmaps/${mindmap.id}`);
  useFetchAttachments(`/api/mindmaps/${mindmap.id}`, mindmap.id);

  // Local, not store state — nothing outside this shell needs to know which view is
  // showing. ReactFlowProvider stays mounted either way so canvas viewport/zoom state
  // survives toggling back and forth.
  const [viewMode, setViewMode] = useState<"canvas" | "outline">("canvas");

  const body = (
    <div className="flex h-svh flex-col">
      <EditorHeader
        viewMode={viewMode}
        onToggleViewMode={() => setViewMode((v) => (v === "canvas" ? "outline" : "canvas"))}
        localOnly={localOnly}
      />
      <ReactFlowProvider>
        <div className="relative flex-1">
          {viewMode === "canvas" ? (
            <>
              <SectionBoundary name="The canvas" fallbackClassName="absolute inset-0">
                <MindmapCanvas endpoint={`/api/mindmaps/${mindmap.id}`} />
              </SectionBoundary>
              <EmptyCanvasHint mindmapId={mindmap.id} />
              <FocusModeBanner />
              <ConnectModeBanner />
              <StructureRepairBanner key={mindmap.id} mindmapId={mindmap.id} content={mindmap.content} />
              <FindBar />
              <CollabStatusBanner />
              <FloatingToolbar endpoint={`/api/mindmaps/${mindmap.id}`} />
              <SectionBoundary name="The details panel" fallbackClassName="absolute top-4 right-4 z-30 w-80 rounded-xl border shadow-elev-2">
                <NodeInspectorPanel endpoint={`/api/mindmaps/${mindmap.id}`} />
              </SectionBoundary>
              <DesktopServerStatus />
            </>
          ) : (
            <SectionBoundary name="The outline" fallbackClassName="absolute inset-0">
              <OutlineView />
            </SectionBoundary>
          )}
        </div>
      </ReactFlowProvider>
    </div>
  );

  if (!liveblocksEnabled) return body;

  return (
    <LiveblocksRoomProvider mindmapId={mindmap.id} userName={userName}>
      {body}
    </LiveblocksRoomProvider>
  );
}
