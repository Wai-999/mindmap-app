import { after } from "next/server";
import { cookies } from "next/headers";

import { auth } from "@/lib/auth";
import { prisma, isPostgres } from "@/lib/prisma";
import { buildDashboardWhere } from "@/lib/mindmap/dashboard-filter";
import {
  compareNames,
  parseSort,
  parseTagIds,
  searchKey,
  searchMindmap,
  sortMindmaps,
  SORT_COOKIE,
} from "@/lib/mindmap/dashboard-search";
import { decodeContent } from "@/lib/mindmap/content-codec";
import { thumbnailUrl } from "@/lib/mindmap/thumbnail-url";
import { purgeUnreferencedAttachments } from "@/lib/mindmap/attachments";
import { purgeExpiredTrash } from "@/lib/mindmap/trash";
import { MindmapGrid } from "@/components/dashboard/mindmap-grid";
import type { MindmapContent, MindmapSummary, FolderSummary, TagSummary } from "@/types/mindmap";

interface DashboardPageProps {
  searchParams: Promise<{ folder?: string; q?: string; tag?: string; view?: string }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const session = await auth();
  const { folder, q, tag, view } = await searchParams;
  const ownerId = session!.user.id;
  const deleted = view === "deleted";
  const sort = parseSort((await cookies()).get(SORT_COOKIE)?.value);
  const tagIds = deleted ? [] : parseTagIds(tag);
  const query = q ?? "";
  const searching = searchKey(query) !== "";

  // Housekeeping after the response is sent (never slows the page): remove files no
  // map or kept version refers to any more. Throttled to once an hour per owner.
  // Maps first (30 days in Recently Deleted → gone, files too), then stray files.
  after(async () => {
    await purgeExpiredTrash(ownerId).catch((err) => console.error("Recently Deleted purge failed", err));
    await purgeUnreferencedAttachments(ownerId).catch((err) => console.error("Attachment purge failed", err));
  });

  // The search looks inside maps too (ideas and notes), so it's done here rather than
  // in the database: a map's ideas are stored as one JSON text.
  const where = buildDashboardWhere({
    ownerId,
    folderId: folder,
    tagIds,
    deleted,
    isPostgres: isPostgres(),
  });

  const [mindmaps, withPicture, folders, folderCounts, tags] = await Promise.all([
    prisma.mindmap.findMany({
      where,
      orderBy: deleted ? { deletedAt: "desc" } : { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        updatedAt: true,
        createdAt: true,
        folderId: true,
        deletedAt: true,
        tags: { select: { id: true, name: true } },
        // Only read while searching.
        content: searching,
      },
    }),
    // Which cards have a picture — the pictures themselves load from their own
    // address, card by card, instead of all coming in the page as base64.
    prisma.mindmap.findMany({ where: { ...where, thumbnail: { not: null } }, select: { id: true } }),
    prisma.folder.findMany({
      where: { ownerId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.mindmap.groupBy({
      by: ["folderId"],
      where: { ownerId, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.tag.findMany({
      where: { ownerId },
      select: { id: true, name: true, _count: { select: { mindmaps: { where: { deletedAt: null } } } } },
    }),
  ]);

  const pictured = new Set(withPicture.map((m) => m.id));
  const snippets = new Map<string, MindmapSummary["snippet"]>();
  const found = searching
    ? mindmaps.filter((m) => {
        let content: MindmapContent | null = null;
        try {
          content = decodeContent(m.content as string);
        } catch {
          content = null; // unreadable: its title can still match
        }
        const hit = searchMindmap(m.title, content, query);
        if (hit) snippets.set(m.id, hit.snippet);
        return hit !== null;
      })
    : mindmaps;

  const summaries: MindmapSummary[] = found.map((m) => ({
    id: m.id,
    title: m.title,
    updatedAt: m.updatedAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    thumbnail: pictured.has(m.id) ? thumbnailUrl(m.id, m.updatedAt) : null,
    folderId: m.folderId,
    tags: [...m.tags].sort((a, b) => compareNames(a.name, b.name)),
    ...(m.deletedAt ? { deletedAt: m.deletedAt.toISOString() } : {}),
    ...(snippets.get(m.id) ? { snippet: snippets.get(m.id) } : {}),
  }));
  // Recently deleted stays newest-deleted first; the maps in use follow the sort menu.
  const ordered = deleted ? summaries : sortMindmaps(summaries, sort);

  const countOf = new Map(folderCounts.map((c) => [c.folderId, c._count._all]));
  const folderSummaries: FolderSummary[] = folders.map((f) => ({ ...f, count: countOf.get(f.id) ?? 0 }));
  const totalCount = folderCounts.reduce((sum, c) => sum + c._count._all, 0);
  const tagSummaries: TagSummary[] = tags
    .map((t) => ({ id: t.id, name: t.name, count: t._count.mindmaps }))
    .sort((a, b) => compareNames(a.name, b.name));

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">
        Welcome back{session?.user?.name ? `, ${session.user.name}` : ""}
      </h1>
      <div className="mt-6">
        <MindmapGrid
          initialMindmaps={ordered}
          folders={folderSummaries}
          tags={tagSummaries}
          totalCount={totalCount}
          activeFolderId={deleted ? null : (folder ?? null)}
          view={deleted ? "deleted" : "all"}
          activeTagIds={tagIds}
          searchQuery={query}
          sort={sort}
        />
      </div>
    </div>
  );
}
