import type { MindmapNodeData } from "@/types/mindmap";
import { nodeKind, type NodeKind } from "@/lib/mindmap/node-kind";

// Copy Style / Paste Style (2b-11): an idea's look, taken from one idea and put on
// others in one step. What counts as "the look" depends on the kind of idea — the
// same things its toolbar offers (mini-toolbar-items.ts), plus the old S/M/L size
// where it still changes how big the text is. Never the text, note, task, picture,
// position or box size.

export type StyleKey = "color" | "textColor" | "size" | "fontSize" | "bold" | "align" | "shape" | "icon";

export const STYLE_KEYS_BY_KIND: Record<NodeKind, readonly StyleKey[]> = {
  card: ["color", "size", "fontSize", "bold", "align", "shape", "icon"],
  sticky: ["color", "fontSize", "bold", "align"],
  // A text box's `color` is its branch lines'; textColor is its text's.
  text: ["color", "textColor", "size", "fontSize", "bold", "align"],
  // Only their branch lines' colour: the S/M/L size of a picture is its width.
  image: ["color"],
  file: ["color"],
  // A frame's tint (3-3).
  frame: ["color"],
};

export type StyleValues = Partial<Pick<MindmapNodeData, StyleKey>>;

/** A copied look: what kind of idea it came from, and every part of the look that
 * kind has — a part left at its default is kept as `undefined`, so pasting it puts
 * the default back. */
export interface CopiedStyle {
  kind: NodeKind;
  values: StyleValues;
}

export function styleOf(data: MindmapNodeData): CopiedStyle {
  const kind = nodeKind(data);
  const values: StyleValues = {};
  for (const key of STYLE_KEYS_BY_KIND[kind]) (values as Record<StyleKey, unknown>)[key] = data[key];
  return { kind, values };
}

/**
 * What pasting `copied` onto an idea changes: the parts of the look both kinds
 * have. A card's shape never lands on a sticky; a sticky's colour does land on a card.
 */
export function pastePatch(copied: CopiedStyle, target: MindmapNodeData): StyleValues {
  const from = new Set(STYLE_KEYS_BY_KIND[copied.kind]);
  const patch: StyleValues = {};
  for (const key of STYLE_KEYS_BY_KIND[nodeKind(target)]) {
    if (from.has(key) && copied.values[key] !== target[key]) {
      (patch as Record<StyleKey, unknown>)[key] = copied.values[key];
    }
  }
  return patch;
}

/** `data` with `patch` applied; a part set to `undefined` is removed (its default). */
export function withStyle(data: MindmapNodeData, patch: StyleValues): MindmapNodeData {
  const keys = Object.keys(patch) as StyleKey[];
  if (keys.length === 0) return data;
  const next: Record<string, unknown> = { ...data };
  for (const key of keys) {
    if (patch[key] === undefined) delete next[key];
    else next[key] = patch[key];
  }
  return next as MindmapNodeData;
}
