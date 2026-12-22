import { bench, describe } from "vitest";

import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";
import { attachmentsByNode, descendantCount, hierarchyIndex, nodeById } from "@/lib/mindmap/graph-index";
import { collapsedIds, getHiddenIds, getHiddenIdsUnder, getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { generateMap, moveOne } from "./generate-map";

// 2b-19: the editor's per-change work at 200 / 1000 / 2000 ideas, before and after.
// "Before" is a copy of the code this slice replaced, so each run compares both on the
// same machine. Run with `npm run bench`.

type State = { nodes: MindmapNode[]; edges: MindmapEdge[]; attachments: AttachmentRecord[] };

// ── before ──────────────────────────────────────────────────────────────────────
const oldChildIds = (edges: MindmapEdge[], id: string) =>
  edges.filter((e) => isHierarchyEdge(e) && e.source === id).map((e) => e.target);
function oldDescendantIds(edges: MindmapEdge[], nodeId: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>([nodeId]);
  const stack = oldChildIds(edges, nodeId);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    stack.push(...oldChildIds(edges, id));
  }
  return result;
}
function oldHiddenIds(nodes: MindmapNode[], edges: MindmapEdge[]): Set<string> {
  const hidden = new Set<string>();
  for (const n of nodes) if (n.data.collapsed) for (const id of oldDescendantIds(edges, n.id)) hidden.add(id);
  return hidden;
}
const oldRootNodes = (nodes: MindmapNode[], edges: MindmapEdge[]) =>
  nodes.filter((n) => !edges.some((e) => isHierarchyEdge(e) && e.target === n.id));

// What one idea on the canvas reads on every change (mindmap-node.tsx): 18 of its
// details, its first picture and file, how many children, and — folded — how many below.
// Every result lands here, so the engine can't skip the work being measured.
const out = { sink: 0 };
function readsBefore(s: State, id: string) {
  for (let k = 0; k < 18; k++) out.sink += s.nodes.find((n) => n.id === id)?.data.label.length ?? 0;
  out.sink += s.attachments.find((a) => a.nodeId === id && a.mimeType.startsWith("image/"))?.size ?? 0;
  out.sink += s.attachments.find((a) => a.nodeId === id)?.size ?? 0;
  out.sink += oldChildIds(s.edges, id).length;
  if (s.nodes.find((n) => n.id === id)?.data.collapsed) out.sink += oldDescendantIds(s.edges, id).length;
}
function readsAfter(s: State, id: string) {
  for (let k = 0; k < 18; k++) out.sink += nodeById(s.nodes).get(id)?.data.label.length ?? 0;
  out.sink += attachmentsByNode(s.attachments).firstImage.get(id)?.size ?? 0;
  out.sink += attachmentsByNode(s.attachments).first.get(id)?.size ?? 0;
  out.sink += hierarchyIndex(s.edges).childrenOf.get(id)?.length ?? 0;
  if (nodeById(s.nodes).get(id)?.data.collapsed) out.sink += descendantCount(hierarchyIndex(s.edges), id);
}

// The canvas's visible pass for one drag frame (mindmap-canvas.tsx).
function canvasFrameBefore(nodes: MindmapNode[], edges: MindmapEdge[]) {
  const hidden = oldHiddenIds(nodes, edges);
  const vn = hidden.size ? nodes.filter((n) => !hidden.has(n.id)) : nodes;
  const ve = hidden.size ? edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target)) : edges;
  out.sink += vn.length + ve.map((e) => ({ ...e, reconnectable: true })).length;
}
function canvasFrameAfter(nodes: MindmapNode[], memo: { key: string; hidden: Set<string> }, edges: MindmapEdge[]) {
  const key = JSON.stringify(collapsedIds(nodes));
  if (key !== memo.key) Object.assign(memo, { key, hidden: getHiddenIdsUnder(JSON.parse(key) as string[], edges) });
  const vn = memo.hidden.size ? nodes.filter((n) => !memo.hidden.has(n.id)) : nodes;
  out.sink += vn.length; // the lines kept their memo: nothing to redo
}

for (const size of [200, 1000, 2000]) {
  describe(`${size} ideas`, () => {
    const map = generateMap(size);
    let frame = 0;
    // A fresh nodes array per run, as the store makes on every change.
    const changed = (): State => ({ ...map, nodes: moveOne(map.nodes, frame++ % size) });

    bench("each idea reads itself after a change — before", () => {
      const s = changed();
      for (const n of s.nodes) readsBefore(s, n.id);
    });
    bench("each idea reads itself after a change — after", () => {
      const s = changed();
      for (const n of s.nodes) readsAfter(s, n.id);
    });

    bench("what folding hides — before", () => {
      out.sink += oldHiddenIds(map.nodes, map.edges).size;
    });
    bench("what folding hides — after", () => {
      out.sink += getHiddenIds(map.nodes, map.edges).size;
    });

    const memo = { key: "", hidden: new Set<string>() };
    bench("canvas pass for one drag frame — before", () => {
      canvasFrameBefore(changed().nodes, map.edges);
    });
    bench("canvas pass for one drag frame — after", () => {
      canvasFrameAfter(changed().nodes, memo, map.edges);
    });

    bench("outline's main ideas — before", () => {
      out.sink += oldRootNodes(map.nodes, map.edges).length;
    });
    bench("outline's main ideas — after", () => {
      out.sink += getRootNodes(map.nodes, map.edges).length;
    });
  });
}
