import type { PrismaClient } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { decodeContent } from "@/lib/mindmap/content-codec";
import { stableStringify } from "@/lib/mindmap/canonical-content";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** A save that only moved nodes, within this long of the latest version, updates it. */
export const POSITION_ONLY_COALESCE_MS = 2 * MINUTE;
export const RECENT_VERSIONS_CAP = 30;
export const VERSION_HARD_CAP = 200;

type VersionsDb = Pick<PrismaClient, "mindmapVersion">;

/**
 * Which versions to keep, given how old they are (newest wins in each bucket):
 * everything from the last hour (at most 30), one per hour for 48 hours, one per
 * day for 30 days, one per week after that — and never more than 200 in total.
 */
export function selectVersionsToKeep(versions: { id: string; createdAt: Date }[], now: number): Set<string> {
  const newestFirst = [...versions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const keep: string[] = [];
  const buckets = new Set<string>();
  let recent = 0;
  for (const v of newestFirst) {
    const t = v.createdAt.getTime();
    const age = now - t;
    if (age < HOUR) {
      if (recent < RECENT_VERSIONS_CAP) {
        keep.push(v.id);
        recent += 1;
      }
      continue;
    }
    const bucket =
      age < 48 * HOUR ? `h${Math.floor(t / HOUR)}` : age < 30 * DAY ? `d${Math.floor(t / DAY)}` : `w${Math.floor(t / WEEK)}`;
    if (buckets.has(bucket)) continue;
    buckets.add(bucket);
    keep.push(v.id);
  }
  return new Set(keep.slice(0, VERSION_HARD_CAP));
}

function withoutPositions(raw: string): string | null {
  try {
    const { nodes, edges } = decodeContent(raw);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    return stableStringify({ nodes: nodes.map(({ position, ...rest }) => rest), edges });
  } catch {
    return null;
  }
}

/** True when the two contents differ only in where nodes sit (not what they are). */
export function isPositionOnlyChange(before: string, after: string): boolean {
  const a = withoutPositions(before);
  return a !== null && a === withoutPositions(after);
}

function sameStoredContent(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    const left = decodeContent(a);
    const right = decodeContent(b);
    return stableStringify({ nodes: left.nodes, edges: left.edges }) === stableStringify({ nodes: right.nodes, edges: right.edges });
  } catch {
    return false;
  }
}

// Called from applyMindmapUpdate on every successful *content* change (not
// title-only saves). Best-effort: a failure here shouldn't fail the save itself —
// version history is a convenience feature, not part of the save's own correctness.
//
// Autosave runs ~1 s after every edit, so most saves are tiny steps. Identical
// content adds nothing; a save that only moved nodes shortly after the latest
// version folds into it; everything else becomes a new version, thinned out by age.
export async function snapshotMindmapVersion(
  mindmapId: string,
  title: string,
  content: string,
  { db = prisma, now = Date.now() }: { db?: VersionsDb; now?: number } = {},
): Promise<void> {
  const latest = await db.mindmapVersion.findFirst({
    where: { mindmapId },
    orderBy: { createdAt: "desc" },
    select: { id: true, content: true, title: true, createdAt: true },
  });
  if (latest && sameStoredContent(latest.content, content)) {
    if (latest.title !== title) await db.mindmapVersion.update({ where: { id: latest.id }, data: { title } });
    return;
  }
  if (
    latest &&
    now - latest.createdAt.getTime() < POSITION_ONLY_COALESCE_MS &&
    isPositionOnlyChange(latest.content, content)
  ) {
    await db.mindmapVersion.update({ where: { id: latest.id }, data: { content, title, createdAt: new Date(now) } });
    return;
  }
  await db.mindmapVersion.create({ data: { mindmapId, title, content, createdAt: new Date(now) } });
  await pruneMindmapVersions(mindmapId, { db, now });
}

export async function pruneMindmapVersions(
  mindmapId: string,
  { db = prisma, now = Date.now() }: { db?: VersionsDb; now?: number } = {},
): Promise<void> {
  const all = await db.mindmapVersion.findMany({ where: { mindmapId }, select: { id: true, createdAt: true } });
  const keep = selectVersionsToKeep(all, now);
  const toDelete = all.filter((v) => !keep.has(v.id)).map((v) => v.id);
  if (toDelete.length === 0) return;
  await db.mindmapVersion.deleteMany({ where: { id: { in: toDelete } } });
}
