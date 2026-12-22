"use client";

import Link from "next/link";
import { Brain, Eye, Pencil } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { SaveStatusIndicator } from "@/components/editor/save-status-indicator";
import { PresentButton } from "@/components/editor/presentation/present-button";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { PresenceAvatars } from "@/components/editor/collab/presence-avatars";
import { useEditorStore } from "@/store/editor-store";
import type { SharePermission } from "@/types/share";

export function SharedViewBanner({
  title,
  permission,
  endpoint,
}: {
  title: string;
  permission: SharePermission;
  endpoint: string;
}) {
  // The map's title as it is now — renamed live by a collaborator (3w-2) — once loaded.
  const liveTitle = useEditorStore((s) => s.title) || title;
  return (
    <header className="bg-background flex h-14 shrink-0 items-center justify-between border-b px-3">
      <div className="flex min-w-0 items-center gap-2">
        <Link href="/" className="shrink-0">
          <Brain className="text-primary size-5" />
        </Link>
        <span className="truncate text-sm font-medium">{liveTitle}</span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {/* Who else has the map open (3w-4) — nothing when no one does. */}
        <PresenceAvatars />
        {permission === "EDIT" && <SaveStatusIndicator />}
        <PresentButton endpoint={endpoint} />
        <ThemeToggle />
        <Badge variant={permission === "EDIT" ? "default" : "secondary"} className="gap-1">
          {permission === "EDIT" ? <Pencil className="size-3" /> : <Eye className="size-3" />}
          {permission === "EDIT" ? "Can edit" : "View only"}
        </Badge>
      </div>
    </header>
  );
}
