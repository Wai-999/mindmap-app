import type { MindmapContent } from "@/types/mindmap";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { displayLabel } from "@/lib/mindmap/node-label";
import { formatRelationship, listRelationships, RELATIONSHIPS_HEADING } from "@/lib/export/relationships";

// Depth -> Word heading level. One Heading1 per primary idea, not a hard section
// break — keeps this structurally analogous to how to-markdown.ts already treats
// multiple roots as a flat run of depth-0 bullets, rather than introducing a concept
// (sections) that doesn't exist anywhere else in the export story. Beyond the deepest
// heading level, later depths fall back to an indented bullet paragraph.
//
// A task's title starts with a check box (☐ / ☑). A note follows its idea as plain
// paragraphs, one per line of text (blank lines just separate them) — as Markdown
// source, the way the PowerPoint export shows notes too. A line break inside an
// idea's text stays a line break.
//
// Dynamically imported — docx is a fairly large dependency only needed when a user
// actually exports to Word, so it's kept out of the editor's main bundle.
export async function exportToDocx(title: string, content: MindmapContent): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import("docx");

  const HEADING_LEVELS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ] as const;

  const paragraphs: InstanceType<typeof Paragraph>[] = [];

  walkForestPreOrder(content.nodes, content.edges, (node, depth) => {
    const task = node.data.task;
    const box = task ? (task.done ? "☑ " : "☐ ") : "";
    const text = node.data.label.trim() ? node.data.label.trim() : displayLabel(node);
    const headingLevel = HEADING_LEVELS[depth];
    const lines = `${headingLevel ? "" : "• "}${box}${text}`.split("\n");
    const children = lines.map((line, i) => new TextRun({ text: line, ...(i > 0 ? { break: 1 } : {}) }));

    paragraphs.push(
      headingLevel
        ? new Paragraph({ children, heading: headingLevel })
        : new Paragraph({ children, indent: { left: depth * 360 } }),
    );

    const note = node.data.note?.replace(/\r\n?/g, "\n");
    for (const line of note?.split("\n") ?? []) {
      if (!line.trim()) continue;
      paragraphs.push(new Paragraph({ text: line, ...(headingLevel ? {} : { indent: { left: depth * 360 + 360 } }) }));
    }
  });

  // Link lines, when there are any (2b-3), as a closing section.
  const relationships = listRelationships(content);
  if (relationships.length > 0) {
    paragraphs.push(new Paragraph({ text: RELATIONSHIPS_HEADING, heading: HeadingLevel.HEADING_1 }));
    for (const r of relationships) paragraphs.push(new Paragraph({ text: `• ${formatRelationship(r)}` }));
  }

  const doc = new Document({
    title,
    sections: [{ children: paragraphs.length > 0 ? paragraphs : [new Paragraph({ text: "" })] }],
  });

  return Packer.toBlob(doc);
}
