import { toast } from "sonner";

import { useEditorStore } from "@/store/editor-store";
import { hasMyanmar, zawgyiToUnicode } from "@/lib/zawgyi";

/**
 * 3z: ideas that just arrived from outside the app (pasted or dropped onto the canvas)
 * whose text is Zawgyi become Unicode — one step, "Converted from Zawgyi · Undo". They
 * appear at once as they came; the conversion follows a moment later (the detector loads
 * on first use). An idea edited in that moment keeps the edit.
 */
export async function convertArrivedIdeas(ids: string[]): Promise<number> {
  const before = useEditorStore.getState().nodes;
  const arrived = ids.flatMap((id) => before.filter((n) => n.id === id));
  const labels = arrived.map((n) => n.data.label);
  if (!labels.some(hasMyanmar)) return 0;

  const converted = await zawgyiToUnicode(labels);
  const now = useEditorStore.getState();
  const unicode: Record<string, string> = {};
  const original: Record<string, string> = {};
  arrived.forEach((node, i) => {
    const text = converted[i];
    if (text === null) return;
    if (now.nodes.find((n) => n.id === node.id)?.data.label !== labels[i]) return; // edited or gone
    unicode[node.id] = text;
    original[node.id] = labels[i];
  });
  const count = now.relabelNodes(unicode);
  if (count > 0) {
    toast("Converted from Zawgyi", { action: { label: "Undo", onClick: () => restoreLabels(unicode, original) } });
  }
  return count;
}

/** Undo: exactly what arrived, for the ideas still reading as converted (one step). */
export function restoreLabels(converted: Record<string, string>, original: Record<string, string>): number {
  const state = useEditorStore.getState();
  const back: Record<string, string> = {};
  for (const [id, text] of Object.entries(converted)) {
    if (state.nodes.find((n) => n.id === id)?.data.label === text) back[id] = original[id];
  }
  return state.relabelNodes(back);
}

/**
 * Pasted text converted (or put back) after its label was closed: in the saved label, if
 * the text is still there — the label is saved trimmed, so trimmed text is looked for too.
 */
export function replaceInSavedLabel(id: string, from: string, to: string): boolean {
  const state = useEditorStore.getState();
  const label = state.nodes.find((n) => n.id === id)?.data.label;
  if (label === undefined || state.readOnly) return false;
  const [find, put] = label.includes(from) ? [from, to] : [from.trim(), to.trim()];
  if (!find || !label.includes(find)) return false;
  state.updateNodeLabel(id, label.replace(find, () => put)); // a function: "$&" in text stays text
  return true;
}
