"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, LayoutGrid, AlignLeft } from "lucide-react";

import { useEditorStore } from "@/store/editor-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SaveStatusIndicator } from "@/components/editor/save-status-indicator";
import { ShareDialog } from "@/components/editor/share/share-dialog";
import { SendCopyMenu } from "@/components/editor/share/send-copy-menu";
import { PresenceAvatars } from "@/components/editor/collab/presence-avatars";
import { PresentButton } from "@/components/editor/presentation/present-button";
import { VersionHistoryPanel } from "@/components/editor/versions/version-history-panel";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { isComposingKey } from "@/components/editor/keyboard/shortcut-scope";

interface EditorHeaderProps {
  viewMode: "canvas" | "outline";
  onToggleViewMode: () => void;
  // The desktop app (a private server on this computer): Share sends a copy instead of
  // making links nobody else could open (3w-3).
  localOnly?: boolean;
}

export function EditorHeader({ viewMode, onToggleViewMode, localOnly = false }: EditorHeaderProps) {
  const mindmapId = useEditorStore((s) => s.mindmapId);
  const title = useEditorStore((s) => s.title);
  const setTitle = useEditorStore((s) => s.setTitle);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);

  function startEditing() {
    setDraftTitle(title);
    setIsEditingTitle(true);
  }

  function commitTitle() {
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== title) setTitle(trimmed);
    setIsEditingTitle(false);
  }

  return (
    <header className="bg-background flex h-14 shrink-0 items-center justify-between border-b px-3">
      <div className="flex min-w-0 items-center gap-1">
        <Button variant="ghost" size="icon-lg" className="shrink-0" asChild>
          <Link href="/dashboard" aria-label="Back to all mind maps" title="Back to all mind maps">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        {isEditingTitle ? (
          <Input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              // Enter that confirms an IME candidate must not also finish the rename.
              if (isComposingKey(e.nativeEvent)) return;
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setDraftTitle(title);
                setIsEditingTitle(false);
              }
            }}
            className="h-8 w-64 font-medium"
          />
        ) : (
          <button
            type="button"
            className="hover:bg-accent truncate rounded-md px-2 py-1 text-sm font-medium"
            onClick={startEditing}
          >
            {title}
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <PresenceAvatars />
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={onToggleViewMode}
          aria-label={viewMode === "canvas" ? "Switch to outline view" : "Switch to canvas view"}
          title={viewMode === "canvas" ? "Switch to outline view" : "Switch to canvas view"}
        >
          {viewMode === "canvas" ? <AlignLeft className="size-4" /> : <LayoutGrid className="size-4" />}
        </Button>
        {mindmapId && <PresentButton endpoint={`/api/mindmaps/${mindmapId}`} />}
        {mindmapId && <VersionHistoryPanel mindmapId={mindmapId} />}
        <SaveStatusIndicator />
        <ThemeToggle />
        {mindmapId &&
          (localOnly ? <SendCopyMenu endpoint={`/api/mindmaps/${mindmapId}`} /> : <ShareDialog mindmapId={mindmapId} />)}
      </div>
    </header>
  );
}
