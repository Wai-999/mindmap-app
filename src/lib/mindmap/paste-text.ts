import type { MindmapEdge, MindmapNode } from "@/types/mindmap";
import { parseOutline, type OutlineItem } from "@/lib/mindmap/parse-outline";
import { splitRelationships } from "@/lib/export/relationships";
import { generateEdgeId, generateNodeId } from "@/lib/mindmap/id";
import { resolveNewNodeColor, resolveNewRootColor } from "@/lib/mindmap/color";
import { computeTreeLayout } from "@/lib/mindmap/layout-tree";
import { boundsOf } from "@/lib/mindmap/clipboard";

// What a paste or drop from outside the app turns into (2a-12), in this order:
// pictures/files → a single web link → text (an outline, or one line). The app's own
// copied ideas are read before any of this (see use-clipboard.ts). Links are never
// opened or fetched: a link becomes an idea that keeps the address in its note.

const MAX_SOURCES = 10;
const STACK_GAP = 32;
const LABEL_MAX = 2000;

export type PasteRoute =
  | { kind: "files"; files: File[] }
  | { kind: "ideas"; items: OutlineItem[]; skipped: number };

/** Something dragged in from outside that the canvas can take: files, a link or text. */
export function canDropOnCanvas(types: readonly string[]): boolean {
  return types.some((t) => t === "Files" || t === "text/uri-list" || t === "text/plain" || t === "text/html");
}

/** The text, when it is exactly one http(s) address. */
export function singleUrl(text: string): string | null {
  const t = text.trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return null;
  try {
    const url = new URL(t);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function domainOf(url: URL): string {
  return url.hostname.replace(/^www\./, "");
}

function decodeSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** A link's address in Markdown, with what would end the link escaped. */
function markdownLink(text: string, href: string): string {
  const label = text.replace(/([[\]\\])/g, "\\$1");
  const target = href.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20");
  return `[${label}](${target})`;
}

/** A link as an idea: a readable address (Burmese paths decoded), the full link in its note
 * — shown readable too, but pointing at the exact address. */
export function urlItem(href: string): OutlineItem {
  const url = new URL(href);
  const path = decodeSafely(url.pathname).replace(/\/$/, "");
  const readable = `${domainOf(url)}${path}${url.search ? decodeSafely(url.search) : ""}`;
  const label = readable.length > 80 ? `${readable.slice(0, 79)}…` : readable;
  return { depth: 0, label: label.slice(0, LABEL_MAX), note: markdownLink(decodeSafely(href), href) };
}

/** The web links (http/https) in copied web content, once each, at most 10. */
export function sourceLinks(html: string, exclude?: string | null): { url: string; domain: string }[] {
  if (!html || typeof DOMParser === "undefined") return [];
  // A parsed document never runs scripts or loads anything; only hrefs are read.
  const doc = new DOMParser().parseFromString(html, "text/html");
  const seen = new Set<string>(exclude ? [exclude] : []);
  const links: { url: string; domain: string }[] = [];
  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    let url: URL;
    try {
      url = new URL(a.getAttribute("href")!);
    } catch {
      continue; // relative links have no page to resolve against
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || seen.has(url.href)) continue;
    seen.add(url.href);
    links.push({ url: url.href, domain: domainOf(url) });
    if (links.length >= MAX_SOURCES) break;
  }
  return links;
}

export function sourcesNote(links: { url: string; domain: string }[]): string {
  return `Sources: ${links.map((l) => markdownLink(l.domain, l.url)).join(" · ")}`;
}

function htmlText(html: string): string {
  if (!html || typeof DOMParser === "undefined") return "";
  return new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
}

// A pasted export's "Relationships" lines (2b-3) aren't ideas: they're left out and
// counted as skipped.
function parseTextOutline(text: string) {
  const { outline, relationships } = splitRelationships(text);
  const parsed = parseOutline(outline);
  return { items: parsed.items, skipped: parsed.skipped + relationships.length };
}

/**
 * Decides what a paste/drop from outside becomes. Pictures/files win — unless the
 * clipboard also has text and no picture in its web content: Word, Excel and Pages
 * add a snapshot image of copied text, and the text is what was meant.
 */
export function routeForeignPaste(input: { files: File[]; text: string; html: string }): PasteRoute | null {
  const { files, html } = input;
  const text = input.text.trim() ? input.text : htmlText(html);
  if (files.length > 0 && !(text.trim() && !/<img[\s>]/i.test(html))) return { kind: "files", files };

  const url = singleUrl(text);
  const parsed = url ? { items: [urlItem(url)], skipped: 0 } : parseTextOutline(text);
  if (parsed.items.length === 0) return null;

  const sources = sourceLinks(html, url);
  if (sources.length > 0) {
    const first = parsed.items[0];
    first.note = first.note ? `${first.note}\n\n${sourcesNote(sources)}` : sourcesNote(sources);
  }
  return { kind: "ideas", items: parsed.items, skipped: parsed.skipped };
}

/**
 * Outline items as new ideas, laid out as a tree (left to right), coloured the way
 * they would be if typed in by hand — under `parentId` when given, else as new main
 * ideas. Ready for pasteNodes, which places them.
 */
export function outlinePayload(
  items: OutlineItem[],
  existingNodes: MindmapNode[],
  existingEdges: MindmapEdge[],
  parentId: string | null,
): { nodes: MindmapNode[]; edges: MindmapEdge[] } {
  const nodes: MindmapNode[] = [];
  const edges: MindmapEdge[] = [];
  let allNodes = existingNodes;
  let allEdges = existingEdges;
  const stack: string[] = [];
  const topOf = new Map<string, string>(); // each new idea → its top-level item
  const topIds: string[] = [];

  for (const item of items) {
    const id = generateNodeId();
    const parent = item.depth === 0 ? parentId : stack[item.depth - 1];
    const color = parent ? resolveNewNodeColor(allNodes, allEdges, parent) : resolveNewRootColor(allNodes, allEdges);
    const node: MindmapNode = {
      id,
      type: "mindmapNode",
      position: { x: 0, y: 0 },
      data: {
        label: item.label,
        color,
        ...(item.note ? { note: item.note } : {}),
        ...(item.task ? { task: { done: item.task.done } } : {}),
      },
    };
    nodes.push(node);
    allNodes = [...allNodes, node];
    if (parent) {
      const edge: MindmapEdge = { id: generateEdgeId(parent, id), type: "mindmapEdge", source: parent, target: id };
      // The line to the paste target is only for colouring here: pasteNodes draws it.
      if (item.depth > 0) edges.push(edge);
      allEdges = [...allEdges, edge];
    }
    stack[item.depth] = id;
    stack.length = item.depth + 1;
    if (item.depth === 0) topIds.push(id);
    topOf.set(id, item.depth === 0 ? id : topOf.get(stack[0])!);
  }

  // Each top-level item is laid out as its own tree, and the trees are stacked in
  // list order — laid out together, an item without children would be set apart from
  // the others and "1. Budget 2. Rent" would read Rent first.
  const positions = new Map<string, { x: number; y: number }>();
  let top = 0;
  for (const rootId of topIds) {
    const group = nodes.filter((n) => topOf.get(n.id) === rootId);
    const laid = computeTreeLayout(group, edges.filter((e) => topOf.get(e.target) === rootId), "LR");
    const placed = group.map((n) => ({ ...n, position: laid[n.id] ?? n.position }));
    const box = boundsOf(placed);
    for (const n of placed) positions.set(n.id, { x: n.position.x - box.x, y: n.position.y - box.y + top });
    top += box.height + STACK_GAP;
  }
  return { nodes: nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position })), edges };
}

const BELOW_GAP = 120;

/**
 * Where new ideas from outside go when there's no pointer or drop point: below
 * everything, left-aligned with the map (like a new standalone item). They have no
 * place of their own to step away from, so the "next to the original" rule for
 * copied ideas doesn't apply. Returns the centre to paste around; undefined on an
 * empty map (anywhere is fine there).
 */
export function belowEverything(existing: MindmapNode[], pasted: MindmapNode[]): { x: number; y: number } | undefined {
  if (existing.length === 0 || pasted.length === 0) return undefined;
  const map = boundsOf(existing);
  const box = boundsOf(pasted);
  return { x: map.x + box.width / 2, y: map.y + map.height + BELOW_GAP + box.height / 2 };
}
