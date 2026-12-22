"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { MindmapCard } from "@/components/dashboard/mindmap-card";
import { CreateMindmapButton } from "@/components/dashboard/create-mindmap-button";
import { EmptyState } from "@/components/dashboard/empty-state";
import { FolderSidebar } from "@/components/dashboard/folder-sidebar";
import { SearchInput } from "@/components/dashboard/search-input";
import { TagFilter } from "@/components/dashboard/tag-filter";
import { SortMenu } from "@/components/dashboard/sort-menu";
import { ManageTagsDialog } from "@/components/dashboard/manage-tags-dialog";
import { TRASH_RETENTION_DAYS } from "@/lib/mindmap/trash-days";
import { sortMindmaps, SORT_COOKIE, type DashboardSort } from "@/lib/mindmap/dashboard-search";
import type { MindmapSummary, FolderSummary, TagSummary } from "@/types/mindmap";

interface MindmapGridProps {
  initialMindmaps: MindmapSummary[];
  folders: FolderSummary[];
  tags: TagSummary[];
  /** Maps in use (all folders), for the sidebar. */
  totalCount?: number;
  activeFolderId: string | null;
  /** The tag filter (maps with all of them). */
  activeTagIds?: string[];
  searchQuery: string;
  sort?: DashboardSort;
  /** "deleted" = the Recently deleted list. */
  view?: "all" | "deleted";
}

export function MindmapGrid({
  initialMindmaps,
  folders: initialFolders,
  tags,
  totalCount,
  activeFolderId,
  activeTagIds = [],
  searchQuery,
  sort: initialSort = "edited",
  view = "all",
}: MindmapGridProps) {
  const inTrash = view === "deleted";
  const router = useRouter();
  const [mindmaps, setMindmaps] = useState(initialMindmaps);
  const [folders, setFolders] = useState(initialFolders);
  const [sort, setSort] = useState(initialSort);
  const [managingTags, setManagingTags] = useState(false);
  const filtering = searchQuery.trim() !== "" || (!inTrash && activeTagIds.length > 0);

  // Resync when the server component re-fetches (router.refresh()/navigation) —
  // useState's initializer only runs once, so without this the grid would never pick
  // up server-side changes (a new duplicate, a folder/tag filter navigation, etc.).
  useEffect(() => setMindmaps(initialMindmaps), [initialMindmaps]);
  useEffect(() => setFolders(initialFolders), [initialFolders]);
  useEffect(() => setSort(initialSort), [initialSort]);

  // Remembered in a cookie, so the page (drawn on the server) comes sorted next time.
  function handleSort(next: DashboardSort) {
    document.cookie = `${SORT_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setSort(next);
    setMindmaps((prev) => sortMindmaps(prev, next));
    router.refresh();
  }


  async function handleRename(id: string, title: string) {
    const previous = mindmaps;
    setMindmaps((prev) => prev.map((m) => (m.id === id ? { ...m, title } : m)));

    const res = await fetch(`/api/mindmaps/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });

    if (!res.ok) {
      setMindmaps(previous);
      toast.error("Couldn't rename the mindmap.");
    }
  }

  async function handleDuplicate(id: string) {
    const res = await fetch(`/api/mindmaps/${id}/duplicate`, { method: "POST" });
    if (!res.ok) {
      toast.error("Couldn't duplicate the mindmap.");
      return;
    }
    router.refresh();
  }

  // Delete = move to Recently deleted, with Undo right there.
  async function handleDelete(id: string) {
    const previous = mindmaps;
    const title = mindmaps.find((m) => m.id === id)?.title ?? "Map";
    setMindmaps((prev) => prev.filter((m) => m.id !== id));

    const res = await fetch(`/api/mindmaps/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setMindmaps(previous);
      toast.error("Couldn't delete the mindmap.");
      return;
    }
    // Longer than the editor's undo toasts: there's no Cmd+Z behind this one (the map
    // is still in Recently deleted either way).
    toast(`“${title}” moved to Recently deleted`, {
      duration: 8000,
      action: { label: "Undo", onClick: () => void restore(id, () => router.refresh()) },
    });
  }

  async function restore(id: string, onDone: () => void) {
    const res = await fetch(`/api/mindmaps/${id}/restore`, { method: "POST" });
    if (!res.ok) {
      toast.error("Couldn't restore the mindmap.");
      return false;
    }
    onDone();
    return true;
  }

  async function handleRestore(id: string) {
    const previous = mindmaps;
    const title = mindmaps.find((m) => m.id === id)?.title ?? "Map";
    setMindmaps((prev) => prev.filter((m) => m.id !== id));
    if (await restore(id, () => toast(`Restored “${title}”`))) return;
    setMindmaps(previous);
  }

  async function handleDeleteForever(id: string) {
    const previous = mindmaps;
    setMindmaps((prev) => prev.filter((m) => m.id !== id));
    const res = await fetch(`/api/mindmaps/${id}?permanent=1`, { method: "DELETE" });
    if (!res.ok) {
      setMindmaps(previous);
      toast.error("Couldn't delete the mindmap.");
    }
  }

  async function handleMove(id: string, folderId: string | null) {
    const previous = mindmaps;
    // Optimistically drop it from the current filtered view if it no longer belongs
    // (moved out of the folder being viewed), otherwise just update its folderId.
    setMindmaps((prev) =>
      activeFolderId && activeFolderId !== folderId
        ? prev.filter((m) => m.id !== id)
        : prev.map((m) => (m.id === id ? { ...m, folderId } : m)),
    );

    const res = await fetch(`/api/mindmaps/${id}/move`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folderId }),
    });
    if (!res.ok) {
      setMindmaps(previous);
      toast.error("Couldn't move the mindmap.");
    }
  }

  function handleTagsChange(id: string, newTags: TagSummary[]) {
    setMindmaps((prev) => prev.map((m) => (m.id === id ? { ...m, tags: newTags } : m)));
    // A newly-created tag (typed in the dialog) won't be in the sidebar's tag filter
    // list yet — refresh so it shows up there too, without losing the optimistic
    // update above in the meantime.
    router.refresh();
  }

  return (
    <div className="flex gap-8">
      <FolderSidebar
        folders={folders}
        activeFolderId={activeFolderId}
        onFoldersChange={setFolders}
        totalCount={totalCount}
        tags={tags}
        onManageTags={() => setManagingTags(true)}
      />
      <ManageTagsDialog tags={tags} open={managingTags} onOpenChange={setManagingTags} />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SearchInput initialQuery={searchQuery} />
            {!inTrash && <TagFilter tags={tags} onManageTags={() => setManagingTags(true)} />}
            {!inTrash && <SortMenu sort={sort} onSortChange={handleSort} />}
          </div>
          {!inTrash && <CreateMindmapButton />}
        </div>
        {inTrash && (
          <p className="text-muted-foreground mt-3 text-sm">
            Deleted maps stay here for {TRASH_RETENTION_DAYS} days, then they&apos;re removed for good.
          </p>
        )}

        {mindmaps.length === 0 ? (
          <div className="mt-4">
            <EmptyState variant={filtering ? "nothing-found" : inTrash ? "deleted" : undefined} />
          </div>
        ) : (
          <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {mindmaps.map((mindmap) => (
              <li key={mindmap.id}>
                <MindmapCard
                  mindmap={mindmap}
                  folders={folders}
                  onRename={handleRename}
                  onDuplicate={handleDuplicate}
                  onDelete={handleDelete}
                  onMove={handleMove}
                  onTagsChange={handleTagsChange}
                  onRestore={inTrash ? handleRestore : undefined}
                  onDeleteForever={inTrash ? handleDeleteForever : undefined}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
