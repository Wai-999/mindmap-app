import { generateNodeId, generateEdgeId } from "@/lib/mindmap/id";
import { resolveNewNodeColor } from "@/lib/mindmap/color";
import { NODE_COLORS } from "@/lib/mindmap/defaults";
import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { connectionBlocker } from "@/lib/mindmap/connections";
import { clampEdgeLabel } from "@/lib/mindmap/edge-style";
import { splitRelationships, type Relationship } from "@/lib/export/relationships";
import type { MindmapContent, MindmapNode, MindmapEdge } from "@/types/mindmap";

interface ParsedLine {
  depth: number;
  label: string;
}

function parseLines(markdown: string): ParsedLine[] {
  const parsed: ParsedLine[] = [];

  for (const rawLine of markdown.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const match = rawLine.match(/^(\s*)[-*]\s+(.*)$/);
    if (!match) continue;

    const [, indent, label] = match;
    const normalizedIndent = indent.replace(/\t/g, "  ");
    const depth = Math.floor(normalizedIndent.length / 2);
    parsed.push({ depth, label: label.trim() });
  }

  return parsed;
}

// Indentation-normalized: the first line is always depth 0 regardless of its actual
// indent, and every later line is clamped to at most one level deeper than the line
// before it — this tolerates inconsistent or partial indentation (common when a list
// is hand-edited) without ever orphaning a subtree. A later line at literal zero
// indent always clamps back down to depth 0 (`Math.min(0, previousDepth + 1)` is
// always 0), so it gets `parentId: null` — i.e. it starts a new, independent primary
// idea rather than attaching to whatever tree came before it. A mindmap can hold
// several such roots (see tree-utils.ts's getRootNodes), matching exportToMarkdown's
// multiple-depth-0-bullets output. Imported content has no meaningful positions, so a
// tree layout (already forest-aware) runs immediately.
export function importFromMarkdown(markdown: string): MindmapContent {
  const { outline, relationships } = splitRelationships(markdown);
  const lines = parseLines(outline);
  if (lines.length === 0) {
    throw new Error('No list items found. Use "- " bullets, one per idea.');
  }

  const nodes: MindmapNode[] = [];
  const edges: MindmapEdge[] = [];
  const stack: string[] = []; // most recent node id seen at each depth

  let previousDepth = 0;
  lines.forEach((line, index) => {
    const depth = index === 0 ? 0 : Math.min(line.depth, previousDepth + 1);
    previousDepth = depth;

    const id = generateNodeId();
    const parentId = depth === 0 ? null : stack[depth - 1];
    const color = parentId ? resolveNewNodeColor(nodes, edges, parentId) : NODE_COLORS[0];

    nodes.push({
      id,
      type: "mindmapNode",
      position: { x: 0, y: 0 }, // overwritten by the layout pass below
      data: { label: line.label || "Untitled", color },
    });

    if (parentId) {
      edges.push({
        id: generateEdgeId(parentId, id),
        type: "mindmapEdge",
        source: parentId,
        target: id,
      });
    }

    stack[depth] = id;
    stack.length = depth + 1;
  });

  addRelationships(nodes, edges, relationships);

  const positions = computeTreeLayout(nodes, edges, "LR");
  const laidOutNodes = nodes.map((n) => ({ ...n, position: positions[n.id] ?? n.position }));

  return { nodes: laidOutNodes, edges };
}

// The export's "Relationships" appendix back into link lines (2b-3). An end is found
// by its idea's text, so a name used by two ideas can't say which one is meant: that
// line is left out, as is one between ideas already joined.
function addRelationships(nodes: MindmapNode[], edges: MindmapEdge[], relationships: Relationship[]) {
  if (relationships.length === 0) return;
  const byLabel = new Map<string, string[]>();
  for (const n of nodes) byLabel.set(n.data.label, [...(byLabel.get(n.data.label) ?? []), n.id]);
  const only = (label: string) => {
    const ids = byLabel.get(label);
    return ids?.length === 1 ? ids[0] : null;
  };
  for (const r of relationships) {
    const source = only(r.from);
    const target = only(r.to);
    if (!source || !target || connectionBlocker(edges, source, target)) continue;
    const label = r.label ? clampEdgeLabel(r.label.replace(/\\([*_`[\]\\])/g, "$1")) : "";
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
