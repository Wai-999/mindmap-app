import type { MindmapNodeData } from "@/types/mindmap";

// What the floating mini-toolbar (W1.14) offers for each kind of idea, kept pure so
// the rules are testable on their own. Every action the dock's old single-selection
// group had is still reachable for every kind it did anything on: shape and icon
// only ever showed on cards, and a text size only on kinds that show text.

export type NodeKind = "card" | "sticky" | "text" | "image" | "file";

export function nodeKind(data: Pick<MindmapNodeData, "imageOnly" | "fileOnly" | "textOnly" | "sticky">): NodeKind {
  if (data.imageOnly) return "image";
  if (data.fileOnly) return "file";
  if (data.textOnly) return "text";
  if (data.sticky) return "sticky";
  return "card";
}

/** Buttons on the pill itself. */
export type ToolbarItem = "color" | "textColor" | "lineColor" | "textSize" | "shape" | "icon" | "details";
/** Entries in its "…" menu. */
export type MoreItem =
  | "lineColor"
  | "addChild"
  | "addSibling"
  | "connect"
  | "focus"
  | "detach"
  | "fitToText"
  | "details"
  | "delete";

// "detach" only shows on an idea that has a parent (node-mini-toolbar).
// "connect" starts connect mode from it (2b-2).
// "fitToText" only shows once the idea has been resized (canFitToText, 2b-8).
const STRUCTURE: MoreItem[] = ["addChild", "addSibling", "connect", "focus", "detach"];

export function toolbarItemsFor(kind: NodeKind): { items: ToolbarItem[]; more: MoreItem[] } {
  switch (kind) {
    case "card":
      return { items: ["color", "textSize", "shape", "icon"], more: [...STRUCTURE, "fitToText", "details", "delete"] };
    case "sticky":
      return { items: ["color", "textSize"], more: [...STRUCTURE, "details", "delete"] };
    case "text":
      // A text box has no body to colour: its own colour is its branch lines'.
      return { items: ["textColor", "textSize"], more: ["lineColor", ...STRUCTURE, "fitToText", "details", "delete"] };
    case "image":
    case "file":
      return { items: ["lineColor", "details"], more: [...STRUCTURE, "delete"] };
  }
}

/**
 * Shown for exactly one settled selection: one idea selected, by someone who can
 * edit, not mid-drag or mid-connection, and actually on screen (not inside a
 * collapsed branch). Several selected → the dock's bulk actions instead.
 */
export function miniToolbarVisible(s: {
  readOnly: boolean;
  selectedCount: number;
  dragging: boolean;
  connecting: boolean;
  hidden: boolean;
}): boolean {
  return !s.readOnly && s.selectedCount === 1 && !s.dragging && !s.connecting && !s.hidden;
}
