import type { Prisma } from "@prisma/client";

export interface DashboardFilterParams {
  ownerId: string;
  folderId?: string;
  query?: string;
  /** Maps with every one of these tags (`?tag=a,b`). */
  tagIds?: string[];
  /** The Recently Deleted list instead of the maps in use. */
  deleted?: boolean;
  isPostgres: boolean;
}

// Extracted for testability — Prisma's `mode: "insensitive"` filter option is
// Postgres-only (SQLite ignores/rejects it), so this branches on the caller-provided
// `isPostgres` flag rather than reaching for lib/prisma.ts's isPostgres() directly,
// keeping this a pure function with no I/O.
export function buildDashboardWhere(params: DashboardFilterParams): Prisma.MindmapWhereInput {
  const { ownerId, folderId, query, tagIds = [], deleted = false, isPostgres } = params;
  const trimmedQuery = query?.trim();

  return {
    ownerId,
    // Maps in use, or (Recently Deleted) only deleted ones — searchable, but folders
    // and tags don't apply there.
    deletedAt: deleted ? { not: null } : null,
    ...(folderId && !deleted ? { folderId } : {}),
    ...(trimmedQuery
      ? {
          title: {
            contains: trimmedQuery,
            ...(isPostgres ? { mode: "insensitive" as const } : {}),
          },
        }
      : {}),
    ...(tagIds.length === 1 && !deleted ? { tags: { some: { id: tagIds[0] } } } : {}),
    ...(tagIds.length > 1 && !deleted ? { AND: tagIds.map((id) => ({ tags: { some: { id } } })) } : {}),
  };
}
