import type { MindmapNodeData } from "@/types/mindmap";

// The kind of idea, from its display flags — decides which controls it offers
// (mini-toolbar-items.ts) and which parts of a copied style it takes (copy-style.ts).
export type NodeKind = "card" | "sticky" | "text" | "image" | "file" | "frame";

export function nodeKind(
  data: Pick<MindmapNodeData, "imageOnly" | "fileOnly" | "textOnly" | "sticky" | "frame">,
): NodeKind {
  if (data.frame) return "frame";
  if (data.imageOnly) return "image";
  if (data.fileOnly) return "file";
  if (data.textOnly) return "text";
  if (data.sticky) return "sticky";
  return "card";
}
