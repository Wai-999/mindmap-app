"use client";

import Link from "next/link";
import { FileQuestion } from "lucide-react";

import { MindmapCardMenu } from "@/components/dashboard/mindmap-card-menu";
import { DeletedCardMenu } from "@/components/dashboard/deleted-card-menu";
import { daysLeftInTrash } from "@/lib/mindmap/trash-days";
import { Badge } from "@/components/ui/badge";
import { relativeTime } from "@/lib/utils";
import type { MindmapSummary, FolderSummary, TagSummary } from "@/types/mindmap";

interface MindmapCardProps {
  mindmap: MindmapSummary;
  folders: FolderSummary[];
  onRename: (id: string, title: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, folderId: string | null) => void;
  onTagsChange: (id: string, tags: TagSummary[]) => void;
  /** Recently deleted: the card can't be opened, only restored or deleted for good. */
  onRestore?: (id: string) => void;
  onDeleteForever?: (id: string) => void;
}

export function MindmapCard({
  mindmap,
  folders,
  onRename,
  onDuplicate,
  onDelete,
  onMove,
  onTagsChange,
  onRestore,
  onDeleteForever,
}: MindmapCardProps) {
  const deletedAt = mindmap.deletedAt ?? null;
  const daysLeft = deletedAt ? daysLeftInTrash(deletedAt) : 0;
  const body = (
    <>
        <div className={`bg-muted flex aspect-4/3 items-center justify-center overflow-hidden ${deletedAt ? "opacity-60 grayscale" : ""}`}>
          {mindmap.thumbnail ? (
            // The map's own picture route (owner-checked, cached for good per version);
            // loaded as the card scrolls into view. next/image would only resize it again.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mindmap.thumbnail} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
          ) : (
            <FileQuestion className="text-muted-foreground/40 size-10" />
          )}
        </div>
        <div className="p-3 pr-10">
          <p className="truncate text-sm font-medium">{mindmap.title}</p>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {deletedAt
              ? `Deleted ${relativeTime(deletedAt)} · ${daysLeft === 0 ? "goes today" : daysLeft === 1 ? "1 day left" : `${daysLeft} days left`}`
              : `Edited ${relativeTime(mindmap.updatedAt)}`}
          </p>
          {mindmap.snippet && (
            // Where the search found it, inside the map.
            <p className="text-muted-foreground mt-1 line-clamp-2 text-xs break-words" data-testid="search-snippet">
              {mindmap.snippet.before}
              {mindmap.snippet.match && (
                <mark className="text-foreground rounded-sm bg-yellow-200/70 px-0.5 dark:bg-yellow-400/30">
                  {mindmap.snippet.match}
                </mark>
              )}
              {mindmap.snippet.after}
            </p>
          )}
          {mindmap.tags.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {mindmap.tags.map((tag) => (
                <Badge key={tag.id} variant="secondary" className="text-[10px]">
                  {tag.name}
                </Badge>
              ))}
            </div>
          )}
        </div>
    </>
  );
  return (
    <div className="group bg-card relative overflow-hidden rounded-xl border transition-shadow hover:shadow-elev-2">
      {deletedAt ? (
        // Not a link: a deleted map opens only once it's restored.
        <div className="block" title="Restore it to open it">{body}</div>
      ) : (
        <Link href={`/mindmap/${mindmap.id}`} className="block">
          {body}
        </Link>
      )}
      <div className="absolute top-2 right-2">
        {deletedAt && onRestore && onDeleteForever ? (
          <DeletedCardMenu mindmap={mindmap} onRestore={onRestore} onDeleteForever={onDeleteForever} />
        ) : (
          <MindmapCardMenu
            mindmap={mindmap}
            folders={folders}
            onRename={onRename}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onMove={onMove}
            onTagsChange={onTagsChange}
          />
        )}
      </div>
    </div>
  );
}
