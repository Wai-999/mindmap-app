import type { MindmapContent } from "@/types/mindmap";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { displayLabel } from "@/lib/mindmap/node-label";

// The "Relationships" appendix (2b-3): link lines written out under the outline in
// Markdown and Word exports, only when a map has any. One line per link, built so a
// person reads it naturally and the Markdown importer can find it again:
//
//   - Grammar → Vocabulary (“then”)     an arrow (a start-only arrow is written
//   - Revision ↔ Past papers             the other way round, so it's always →)
//   - Exams — Notes                      no arrows
//
// Read back by splitRelationships: the importer turns them into links again, and
// paste leaves them out instead of making an idea of each line.

export const RELATIONSHIPS_HEADING = "Relationships";

export type RelationshipMark = "→" | "↔" | "—";

export interface Relationship {
  from: string;
  to: string;
  mark: RelationshipMark;
  label?: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function listRelationships(content: MindmapContent): Relationship[] {
  // Named as in the outline above it (a picture-only idea is "Image").
  const labelOf = new Map(content.nodes.map((n) => [n.id, displayLabel(n)]));
  const result: Relationship[] = [];
  for (const e of content.edges) {
    if (isHierarchyEdge(e) || e.source === e.target) continue;
    const source = labelOf.get(e.source);
    const target = labelOf.get(e.target);
    if (source === undefined || target === undefined) continue;
    const toTarget = e.data?.endMarker === "arrow";
    const toSource = e.data?.startMarker === "arrow";
    const label = e.data?.label ? oneLine(e.data.label) : "";
    const flip = toSource && !toTarget;
    result.push({
      from: flip ? target : source,
      to: flip ? source : target,
      mark: toTarget && toSource ? "↔" : toTarget || toSource ? "→" : "—",
      ...(label ? { label } : {}),
    });
  }
  return result;
}

export function formatRelationship(r: Relationship, escape: (text: string) => string = (t) => t): string {
  const label = r.label ? ` (“${escape(r.label)}”)` : "";
  return `${escape(r.from)} ${r.mark} ${escape(r.to)}${label}`;
}

const HEADING = new RegExp(`^#{1,6}\\s+${RELATIONSHIPS_HEADING}\\s*$`, "i");
const LINE = /^[-*]\s+(.+?) (→|↔|—) (.+?)(?: \(“(.*)”\))?\s*$/;

/**
 * Finds our appendix at the end of Markdown text: the last "## Relationships"
 * heading, when every non-empty line after it is a relationship. Anything else
 * (someone's own notes under that heading) is left alone and stays in the outline.
 * The labels come back exactly as written (still Markdown-escaped).
 */
export function splitRelationships(text: string): { outline: string; relationships: Relationship[] } {
  const lines = text.split(/\r?\n/);
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (HEADING.test(lines[i].trim())) {
      at = i;
      break;
    }
  }
  if (at < 0) return { outline: text, relationships: [] };

  const relationships: Relationship[] = [];
  for (const raw of lines.slice(at + 1)) {
    const line = raw.trim();
    if (!line) continue;
    const m = LINE.exec(line);
    if (!m) return { outline: text, relationships: [] };
    const [, from, mark, to, label] = m;
    relationships.push({ from: from.trim(), to: to.trim(), mark: mark as RelationshipMark, ...(label ? { label } : {}) });
  }
  return { outline: lines.slice(0, at).join("\n").trimEnd(), relationships };
}
