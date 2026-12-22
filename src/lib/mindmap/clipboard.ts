import { z } from "zod";

import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";
import { storedContentSchema } from "@/lib/validations/mindmap";
import { generateEdgeId, generateNodeId } from "@/lib/mindmap/id";
import { getParentId, getSubtreeIds, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { isFreeItem } from "@/lib/mindmap/layout-forest";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import { getNodeSize } from "@/lib/mindmap/node-size";

// Copy / cut / paste of ideas (2a-11). What goes on the system clipboard is a small,
// versioned envelope — the copied ideas with everything that hangs off them, the
// lines between them, and which files belong to them — plus a plain-text outline so
// a paste into Notes, Word or a chat gets the words.

/** The clipboard type this app reads back. Other apps only see the text. */
export const CLIPBOARD_MIME = "application/x-mindmap+json";

/** The most ideas one map holds (the save format's own cap). */
export const MAX_MAP_NODES = 2000;
export const MAX_MAP_EDGES = 4000;

export interface ClipboardFile {
  id: string;
  nodeId: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface ClipboardPayload {
  app: "mindmap";
  v: 1;
  /** The map it was copied from: its files can be copied along (same owner only). */
  mapId: string | null;
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  files: ClipboardFile[];
}

const fileSchema = z.object({
  id: z.string().max(100),
  nodeId: z.string().max(100),
  name: z.string().max(500),
  mimeType: z.string().max(200),
  size: z.number().nonnegative(),
});

// Same rules as saved content (unknown future fields on ideas/lines are kept, sizes
// capped), so anything that pastes is something the map can also save.
const payloadSchema = z.object({
  app: z.literal("mindmap"),
  v: z.literal(1),
  mapId: z.string().max(100).nullable().optional(),
  nodes: storedContentSchema.shape.nodes,
  edges: storedContentSchema.shape.edges,
  files: z.array(fileSchema).max(MAX_MAP_NODES).optional(),
});

/** Selected ideas plus everything hanging off them (collapsed parts too), map order kept. */
export function expandSelection(edges: MindmapEdge[], selectedIds: string[]): Set<string> {
  const ids = new Set<string>();
  for (const id of selectedIds) for (const d of getSubtreeIds(edges, id)) ids.add(d);
  return ids;
}

function plainNode(n: MindmapNode): MindmapNode {
  // Copies arrive unlocked, on the default layer (3-1): they're made to be moved.
  const data = { ...n.data };
  delete data.locked;
  return {
    id: n.id,
    type: "mindmapNode",
    position: { x: n.position.x, y: n.position.y },
    ...(n.width !== undefined ? { width: n.width } : {}),
    ...(n.height !== undefined ? { height: n.height } : {}),
    data,
  };
}

function plainEdge(e: MindmapEdge): MindmapEdge {
  return {
    id: e.id,
    type: "mindmapEdge",
    source: e.source,
    target: e.target,
    ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}),
    ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
    ...(e.data ? { data: { ...e.data } } : {}),
  };
}

/** What Copy puts on the clipboard for these selected ideas (null: nothing to copy). */
export function buildClipboard(
  nodes: MindmapNode[],
  edges: MindmapEdge[],
  attachments: AttachmentRecord[],
  selectedIds: string[],
  mapId: string | null,
): ClipboardPayload | null {
  const ids = expandSelection(edges, selectedIds.filter((id) => nodes.some((n) => n.id === id)));
  if (ids.size === 0) return null;
  return {
    app: "mindmap",
    v: 1,
    mapId,
    nodes: nodes.filter((n) => ids.has(n.id)).map(plainNode),
    // Branch lines and plain links, as long as both ends were copied.
    edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map(plainEdge),
    files: attachments
      .filter((a) => ids.has(a.nodeId))
      .map((a) => ({ id: a.id, nodeId: a.nodeId, name: a.name, mimeType: a.mimeType, size: a.size })),
  };
}

/** The two clipboard entries: the app's own copy and a plain-text outline. */
export function serializeClipboard(payload: ClipboardPayload): { json: string; text: string } {
  return { json: JSON.stringify(payload), text: exportToMarkdown({ nodes: payload.nodes, edges: payload.edges }) };
}

/**
 * Reads clipboard text back into a payload — or null if it isn't this app's, is
 * malformed, or is too big. Lines to missing ideas, repeated ids, second parents and
 * loops are dropped, so a hand-edited clipboard can't break the map's tree.
 */
export function parseClipboard(raw: string | null | undefined): ClipboardPayload | null {
  if (!raw || raw.length > 20_000_000) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = payloadSchema.safeParse(data);
  if (!parsed.success) return null;

  const seen = new Set<string>();
  const nodes = (parsed.data.nodes as MindmapNode[]).filter((n) => !seen.has(n.id) && seen.add(n.id));
  const parentOf = new Map<string, string>();
  const isAncestor = (a: string, of: string) => {
    for (let cur: string | undefined = of, steps = 0; cur && steps <= nodes.length; cur = parentOf.get(cur), steps++) {
      if (cur === a) return true;
    }
    return false;
  };
  const edgeIds = new Set<string>();
  const edges = (parsed.data.edges as MindmapEdge[]).filter((e) => {
    if (!seen.has(e.source) || !seen.has(e.target) || e.source === e.target || edgeIds.has(e.id)) return false;
    if (isHierarchyEdge(e)) {
      if (parentOf.has(e.target) || isAncestor(e.target, e.source)) return false;
      parentOf.set(e.target, e.source);
    }
    edgeIds.add(e.id);
    return true;
  });
  if (nodes.length === 0) return null;
  return {
    app: "mindmap",
    v: 1,
    mapId: parsed.data.mapId ?? null,
    nodes,
    edges,
    files: (parsed.data.files ?? []).filter((f) => seen.has(f.nodeId)),
  };
}

export interface Instance {
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  /** Old id → new id. */
  idMap: Map<string, string>;
  /** The pasted branches' first ideas (nothing above them was copied), map order. */
  topIds: string[];
}

/**
 * Fresh copies with new ids, moved by `offset`. A plain link and a branch line between
 * the same two ideas would share an id: the branch line wins (as when a link becomes
 * a branch).
 */
export function instantiate(payload: Pick<ClipboardPayload, "nodes" | "edges">, offset = { x: 0, y: 0 }): Instance {
  const idMap = new Map(payload.nodes.map((n) => [n.id, generateNodeId()]));
  const nodes = payload.nodes.map((n) => ({
    ...plainNode(n),
    id: idMap.get(n.id)!,
    position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
  }));
  const ordered = [...payload.edges.filter(isHierarchyEdge), ...payload.edges.filter((e) => !isHierarchyEdge(e))];
  const taken = new Set<string>();
  const kept = new Set<MindmapEdge>();
  for (const e of ordered) {
    const id = generateEdgeId(idMap.get(e.source)!, idMap.get(e.target)!);
    if (!taken.has(id)) {
      taken.add(id);
      kept.add(e);
    }
  }
  const edges = payload.edges
    .filter((e) => kept.has(e))
    .map((e) => {
      const source = idMap.get(e.source)!;
      const target = idMap.get(e.target)!;
      return { ...plainEdge(e), id: generateEdgeId(source, target), source, target };
    });
  const topIds = nodes.filter((n) => !getParentId(edges, n.id)).map((n) => n.id);
  return { nodes, edges, idMap, topIds };
}

/**
 * Where a paste goes. One idea selected (shown, and an idea — not a sticky note, text,
 * image or file) and only ideas on the clipboard: they become its children, as in
 * other mind-map apps. Otherwise they land free at the pointer or the middle of the view.
 */
export function pasteParent(
  nodes: MindmapNode[],
  selectedIds: string[],
  hidden: Set<string>,
  payload: Pick<ClipboardPayload, "nodes" | "edges">,
): string | null {
  if (selectedIds.length !== 1 || hidden.has(selectedIds[0])) return null;
  const target = nodes.find((n) => n.id === selectedIds[0]);
  if (!target || isFreeItem(target)) return null;
  const tops = payload.nodes.filter((n) => !getParentId(payload.edges, n.id));
  return tops.length > 0 && tops.every((n) => !isFreeItem(n)) ? target.id : null;
}

/** The box around these ideas (a card not measured yet counts at its usual size). */
export function boundsOf(nodes: MindmapNode[]): { x: number; y: number; width: number; height: number } {
  const xs = nodes.map((n) => n.position.x);
  const ys = nodes.map((n) => n.position.y);
  const right = nodes.map((n) => n.position.x + getNodeSize(n).width);
  const bottom = nodes.map((n) => n.position.y + getNodeSize(n).height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...right) - x, height: Math.max(...bottom) - y };
}
