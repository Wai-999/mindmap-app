import type { MindmapNode, MindmapNodeData } from "@/types/mindmap";

// 2b-20: what a screen reader says for each idea on the canvas. React Flow puts a
// node's ariaLabel on its focusable wrapper; without one an idea was announced as a
// bare "group, node". Built only from the idea itself, so it can be cached on the
// node object: a drag (new positions, same data… but new objects only for what moved)
// re-labels just what moved, and untouched ideas keep their identity for React Flow.

export function ideaAriaLabel(data: MindmapNodeData): string {
  const text = data.label.replace(/\s+/g, " ").trim();
  // A frame (3-3) is read as one, with its title if it has one.
  if (data.frame) return [text ? `Frame: ${text}` : "Frame", data.locked && "locked"].filter(Boolean).join(", ");
  const name = text || (data.imageOnly ? "Picture" : data.fileOnly ? "File" : "Untitled idea");
  const parts = [data.icon ? `${data.icon} ${name}` : name];
  if (data.sticky) parts.push("sticky note");
  if (data.task) {
    parts.push(data.task.done ? "task, done" : "task, not done");
    if (data.task.priority) parts.push(`${data.task.priority} priority`);
    if (data.task.dueDate) parts.push(`due ${data.task.dueDate}`);
  }
  if (data.note?.trim()) parts.push("has a note");
  if (data.collapsed) parts.push("folded");
  return parts.join(", ");
}

const labelled = new WeakMap<MindmapNode, MindmapNode>();

/** Each idea with its spoken label (and "idea", not React Flow's "node", as its kind). */
export function withAriaLabels(nodes: MindmapNode[]): MindmapNode[] {
  return nodes.map((node) => {
    let out = labelled.get(node);
    if (!out) {
      const role = node.data.frame ? "frame" : "idea";
      out = { ...node, ariaLabel: ideaAriaLabel(node.data), domAttributes: { "aria-roledescription": role } };
      labelled.set(node, out);
    }
    return out;
  });
}
