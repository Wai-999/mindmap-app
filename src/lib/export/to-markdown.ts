import type { MindmapContent, MindmapNode } from "@/types/mindmap";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { displayLabel } from "@/lib/mindmap/node-label";
import { formatRelationship, listRelationships, RELATIONSHIPS_HEADING } from "@/lib/export/relationships";

function escapeMarkdown(text: string): string {
  return text.replace(/([\\*_`[\]])/g, "\\$1");
}

// An idea's text on its bullet line: a line break in it is written <br> (Markdown
// shows it as one; the importer reads it back as one).
function bulletText(node: MindmapNode): string {
  const text = node.data.label.trim() ? node.data.label.trim() : displayLabel(node);
  return text
    .split("\n")
    .map((line) => escapeMarkdown(line.replace(/\s+/g, " ").trim()))
    .join("<br>");
}

// Depth-first traversal from each root, one 2-space-indented bullet per node. A
// mindmap can hold several independent primary ideas — each root's tree is walked in
// turn, and every root starts fresh at depth 0, so multiple depth-0 bullets in the
// output are exactly how from-markdown.ts's parser expects to see multiple roots.
//
// A task is a check box (- [ ] / - [x]). A note follows its idea as a quote ("> "
// lines, an empty ">" for a blank line), indented under it: Markdown readers show it
// as part of that item, and nothing in it — lists, headings, code — can be mistaken
// for an idea when the file is imported again. The note itself is Markdown already,
// so it's written as it is.
export function exportToMarkdown(content: MindmapContent): string {
  const lines: string[] = [];
  walkForestPreOrder(content.nodes, content.edges, (node, depth) => {
    const indent = "  ".repeat(depth);
    const task = node.data.task;
    const box = task ? (task.done ? "[x] " : "[ ] ") : "";
    lines.push(`${indent}- ${box}${bulletText(node)}`);
    const note = node.data.note?.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
    if (note) for (const line of note.split("\n")) lines.push(`${indent}  >${line ? ` ${line}` : ""}`);
  });
  // Link lines, when there are any (2b-3) — importFromMarkdown reads them back.
  const relationships = listRelationships(content);
  if (relationships.length > 0) {
    lines.push("", `## ${RELATIONSHIPS_HEADING}`, "");
    for (const r of relationships) lines.push(`- ${formatRelationship(r, escapeMarkdown)}`);
  }
  return lines.join("\n");
}
