import { generateEdgeId } from "@/lib/mindmap/id";
import { connectionBlocker } from "@/lib/mindmap/connections";
import { clampEdgeLabel } from "@/lib/mindmap/edge-style";
import { parseOutline } from "@/lib/mindmap/parse-outline";
import { outlinePayload } from "@/lib/mindmap/paste-text";
import { splitRelationships, type Relationship } from "@/lib/export/relationships";
import type { MindmapContent, MindmapNode, MindmapEdge } from "@/types/mindmap";

// Text in, a new map's content out (2b-15). The same forgiving reader as paste
// (parseOutline: headings, any bullet or number style including Burmese ၁။, check
// boxes, notes, plain lists), so what pastes well imports well. Each top-level item
// starts its own tree; a deeper jump than one level is pulled up rather than leaving
// an idea without a parent. The "Relationships" appendix our export writes comes back
// as link lines. Imported text has no positions, so the trees are laid out left to
// right and stacked in list order (outlinePayload, as for paste).
export function importOutline(markdown: string): { content: MindmapContent; skipped: number } {
  const { outline, relationships } = splitRelationships(markdown);
  const { items, skipped } = parseOutline(outline);
  if (items.length === 0) {
    throw new Error("Nothing to import — no ideas found in that text.");
  }
  const { nodes, edges } = outlinePayload(items, [], [], null);
  addRelationships(nodes, edges, relationships);
  return { content: { nodes, edges }, skipped };
}

export function importFromMarkdown(markdown: string): MindmapContent {
  return importOutline(markdown).content;
}

const unescapeMarkdown = (text: string) => text.replace(/\\([*_`[\]\\])/g, "$1");

// The export's "Relationships" appendix back into link lines (2b-3). An end is found
// by its idea's text, so a name used by two ideas can't say which one is meant: that
// line is left out, as is one between ideas already joined.
function addRelationships(nodes: MindmapNode[], edges: MindmapEdge[], relationships: Relationship[]) {
  if (relationships.length === 0) return;
  const byLabel = new Map<string, string[]>();
  // Matched as written in the appendix: on one line (a two-line idea is one line there),
  // in one Unicode form (the outline's labels are NFC already; text typed into the
  // appendix by hand may not be).
  const key = (label: string) => label.normalize("NFC").replace(/\s+/g, " ").trim();
  for (const n of nodes) byLabel.set(key(n.data.label), [...(byLabel.get(key(n.data.label)) ?? []), n.id]);
  const only = (label: string) => {
    const ids = byLabel.get(key(label));
    return ids?.length === 1 ? ids[0] : null;
  };
  for (const r of relationships) {
    // Written escaped, like the outline; the outline's labels are read back unescaped.
    const source = only(unescapeMarkdown(r.from));
    const target = only(unescapeMarkdown(r.to));
    if (!source || !target || connectionBlocker(edges, source, target)) continue;
    const label = r.label ? clampEdgeLabel(unescapeMarkdown(r.label)) : "";
    edges.push({
      id: generateEdgeId(source, target),
      type: "mindmapEdge",
      source,
      target,
      data: {
        kind: "link",
        ...(r.mark === "—" ? {} : { endMarker: "arrow" as const }),
        ...(r.mark === "↔" ? { startMarker: "arrow" as const } : {}),
        ...(label ? { label } : {}),
      },
    });
  }
}
