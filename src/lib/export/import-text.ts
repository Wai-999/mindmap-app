import type { MindmapContent } from "@/types/mindmap";
import { parseJsonImport } from "@/lib/export/from-json";
import { importOutline } from "@/lib/export/from-markdown";
import { normalizeForest, structureProblemCount } from "@/lib/mindmap/normalize-forest";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { displayLabel } from "@/lib/mindmap/node-label";
import { getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";

// What the Import dialog shows before anything changes (2b-15): what kind of text it
// is, the map it becomes (branches repaired — normalizeForest runs on import), a
// short preview and the title a new map would get.

export const MAX_IMPORT_IDEAS = 2000; // as the content schema
export const MAX_IMPORT_LINES = 4000;
export const PREVIEW_ROWS = 8;
const TITLE_MAX = 200;
const PREVIEW_LABEL_MAX = 80;

export type ImportKind = "json" | "outline";

export interface PreviewRow {
  depth: number;
  label: string;
  task?: "done" | "open";
}

export interface PreparedImport {
  kind: ImportKind;
  content: MindmapContent;
  /** For "Open as a new map": the backup's title, else the file's name, else the first idea. */
  title: string;
  ideas: number;
  links: number;
  /** Lines of text that couldn't be an idea (rules, code, empty bullets, …). */
  skipped: number;
  /** Lines that didn't fit the branches and were repaired (see normalize-forest.ts). */
  repaired: number;
  preview: PreviewRow[];
}

/** A .json file, or text that starts like a JSON object, is a backup; anything else an outline. */
export function detectImportKind(text: string, fileName?: string | null): ImportKind {
  const extension = fileName?.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  if (extension === "json") return "json";
  if (extension === "md" || extension === "markdown" || extension === "txt") return "outline";
  return /^\s*\{/.test(text) ? "json" : "outline";
}

// At most `max` UTF-16 units (what the server's limits count), cut between whole
// letters: a Burmese consonant keeps its vowel signs, an emoji stays whole.
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const pieces =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment)
      : [...text];
  let out = "";
  for (const piece of pieces) {
    if (out.length + piece.length > max - 1) break;
    out += piece;
  }
  return `${out}…`;
}

function fileTitle(fileName?: string | null): string {
  if (!fileName) return "";
  return fileName
    .replace(/\.[^.]+$/, "")
    .replace(/\.mindmap$/i, "") // "Trip.mindmap.json", as Export all names them
    .replace(/[_\s]+/g, " ")
    .trim();
}

export function prepareImport(text: string, fileName?: string | null): PreparedImport {
  const kind = detectImportKind(text, fileName);
  let content: MindmapContent;
  let skipped = 0;
  let backupTitle = "";
  if (kind === "json") {
    const parsed = parseJsonImport(text);
    content = parsed.content;
    backupTitle = parsed.title?.trim() ?? "";
    if (content.nodes.length === 0) throw new Error("That backup has no ideas in it.");
  } else {
    const parsed = importOutline(text);
    content = parsed.content;
    skipped = parsed.skipped;
    if (content.nodes.length > MAX_IMPORT_IDEAS) {
      throw new Error(`That's ${content.nodes.length} ideas — a map can hold up to ${MAX_IMPORT_IDEAS}.`);
    }
    if (content.edges.length > MAX_IMPORT_LINES) {
      throw new Error(`That's ${content.edges.length} lines — a map can hold up to ${MAX_IMPORT_LINES}.`);
    }
  }

  const { edges, report } = normalizeForest(content.nodes, content.edges);
  content = { ...content, edges };

  const preview: PreviewRow[] = [];
  walkForestPreOrder(content.nodes, edges, (node, depth) => {
    if (preview.length >= PREVIEW_ROWS) return;
    const task = node.data.task;
    preview.push({
      depth,
      label: cut(displayLabel(node), PREVIEW_LABEL_MAX),
      ...(task ? { task: task.done ? ("done" as const) : ("open" as const) } : {}),
    });
  });

  const firstIdea = getRootNodes(content.nodes, edges)[0];
  const title = cut(backupTitle || fileTitle(fileName) || (firstIdea ? displayLabel(firstIdea) : ""), TITLE_MAX);

  return {
    kind,
    content,
    title: title || "Imported map",
    ideas: content.nodes.length,
    links: edges.filter((e) => !isHierarchyEdge(e)).length,
    skipped,
    repaired: structureProblemCount(report),
    preview,
  };
}
