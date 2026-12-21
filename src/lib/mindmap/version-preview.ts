import type { MindmapContent, MindmapNode } from "@/types/mindmap";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";

// Helpers for the Version history panel: grouping by day, what changed since a
// version, and a read-only outline of it (shown before Restore).

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Today / Yesterday / a date, in the computer's own time zone; newest first. */
export function groupVersionsByDay<T extends { createdAt: string }>(
  versions: T[],
  now: Date = new Date(),
  locale?: string,
): { label: string; items: T[] }[] {
  const today = startOfDay(now);
  const yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const dateFormat = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
  const withYear = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  const groups: { label: string; items: T[] }[] = [];
  const sorted = [...versions].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const v of sorted) {
    const at = new Date(v.createdAt);
    const day = startOfDay(at);
    const label =
      day === today
        ? "Today"
        : day === yesterday
          ? "Yesterday"
          : (at.getFullYear() === now.getFullYear() ? dateFormat : withYear).format(at);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(v);
    else groups.push({ label, items: [v] });
  }
  return groups;
}

export interface VersionChanges {
  /** Ideas on the map now that the version doesn't have. */
  added: number;
  /** Ideas in the version that aren't on the map now. */
  removed: number;
  /** Ideas in both whose text differs. */
  renamed: number;
}

/** What changed between a version and the map as it is now. */
export function changesSinceVersion(current: MindmapContent, version: MindmapContent): VersionChanges {
  const before = new Map(version.nodes.map((n) => [n.id, n.data.label ?? ""]));
  const now = new Map(current.nodes.map((n) => [n.id, n.data.label ?? ""]));
  let added = 0;
  let renamed = 0;
  for (const [id, label] of now) {
    if (!before.has(id)) added += 1;
    else if (before.get(id)!.normalize("NFC") !== label.normalize("NFC")) renamed += 1;
  }
  let removed = 0;
  for (const id of before.keys()) if (!now.has(id)) removed += 1;
  return { added, removed, renamed };
}

function displayLabel(node: MindmapNode): string {
  const text = (node.data.label ?? "").replace(/\s+/g, " ").trim();
  if (text) return text;
  if (node.data.imageOnly) return "Image";
  if (node.data.fileOnly) return "File";
  return "Untitled";
}

/** The version's ideas as an indented list, in map order. */
export function versionOutline(content: MindmapContent): { id: string; label: string; depth: number }[] {
  const lines: { id: string; label: string; depth: number }[] = [];
  walkForestPreOrder(content.nodes, content.edges, (node, depth) => lines.push({ id: node.id, label: displayLabel(node), depth }));
  return lines;
}
