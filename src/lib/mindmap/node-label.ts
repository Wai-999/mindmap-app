import type { MindmapNode } from "@/types/mindmap";

/** An idea's name for menus, toasts and outlines: its text on one line, or what it is. */
export function displayLabel(node: Pick<MindmapNode, "data">): string {
  const text = (node.data.label ?? "").replace(/\s+/g, " ").trim();
  if (text) return text;
  if (node.data.imageOnly) return "Image";
  if (node.data.fileOnly) return "File";
  if (node.data.frame) return "Frame";
  return "Untitled";
}

/** displayLabel cut to `max` characters (whole code points, so Burmese/emoji stay intact). */
export function shortLabel(node: Pick<MindmapNode, "data">, max = 28): string {
  const chars = [...displayLabel(node)];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}
