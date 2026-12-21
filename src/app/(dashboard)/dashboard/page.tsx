import { after } from "next/server";

import { auth } from "@/lib/auth";
import { prisma, isPostgres } from "@/lib/prisma";
import { buildDashboardWhere } from "@/lib/mindmap/dashboard-filter";
import { purgeUnreferencedAttachments } from "@/lib/mindmap/attachments";
import { purgeExpiredTrash } from "@/lib/mindmap/trash";
import { MindmapGrid } from "@/components/dashboard/mindmap-grid";
import type { MindmapSummary, FolderSummary, TagSummary } from "@/types/mindmap";

interface DashboardPageProps {
  searchParams: Promise<{ folder?: string; q?: string; tag?: string; view?: string }>;
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const session = await auth();
  const { folder, q, tag, view } = await searchParams;
  const ownerId = session!.user.id;
  const deleted = view === "deleted";

  // Housekeeping after the response is sent (never slows the page): remove files no
  // map or kept version refers to any more. Throttled to once an hour per owner.
  // Maps first (30 days in Recently Deleted → gone, files too), then stray files.
  after(async () => {
    await purgeExpiredTrash(ownerId).catch((err) => console.error("Recently Deleted purge failed", err));
    await purgeUnreferencedAttachments(ownerId).catch((err) => console.error("Attachment purge failed", err));
  });

  const where = buildDashboardWhere({
    ownerId,
    folderId: folder,
    query: q,
    tagId: tag,
    deleted,
    isPostgres: isPostgres(),
  });

  const [mindmaps, folders, tags] = await Promise.all([
    prisma.mindmap.findMany({
      where,
      orderBy: deleted ? { deletedAt: "desc" } : { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        updatedAt: true,
        createdAt: true,
        thumbnail: true,
        folderId: true,
        deletedAt: true,
        tags: { select: { id: true, name: true } },
      },
    }),
    prisma.folder.findMany({
      where: { ownerId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.tag.findMany({
      where: { ownerId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const summaries: MindmapSummary[] = mindmaps.map((m) => ({
    id: m.id,
    title: m.title,
    updatedAt: m.updatedAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    thumbnail: m.thumbnail,
    folderId: m.folderId,
    tags: m.tags,
    ...(m.deletedAt ? { deletedAt: m.deletedAt.toISOString() } : {}),
  }));
  const folderSummaries: FolderSummary[] = folders;
  const tagSummaries: TagSummary[] = tags;

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">
        Welcome back{session?.user?.name ? `, ${session.user.name}` : ""}
      </h1>
      <div className="mt-6">
        <MindmapGrid
          initialMindmaps={summaries}
          folders={folderSummaries}
          tags={tagSummaries}
          activeFolderId={deleted ? null : (folder ?? null)}
          view={deleted ? "deleted" : "all"}
          activeTagId={tag ?? null}
          searchQuery={q ?? ""}
        />
      </div>
    </div>
  );
}
