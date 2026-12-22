import type { MindmapContent } from "@/types/mindmap";

/**
 * The dashboard's search, sort and tag filter — pure, so the page (a server component)
 * and the tests share them.
 *
 * Search looks in a map's title and in every idea's text and note. Text is compared in
 * one Unicode form (NFC: Burmese typed on different keyboards can store the same word
 * in different orders), without zero-width spaces (common inside Burmese text, invisible
 * to the eye) and with any run of white space as one space, ignoring case.
 */

const ZERO_WIDTH = /[\u200B\u200C\u200D\u2060\uFEFF]/g;

/** As shown in a snippet: one form, no zero-width spaces, white space as single spaces. */
function cleanText(text: string): string {
  return text.normalize("NFC").replace(ZERO_WIDTH, "").replace(/\s+/g, " ").trim();
}

/** As compared: cleaned and lower-cased. */
export function searchKey(text: string): string {
  return cleanText(text).toLowerCase();
}

export interface SearchSnippet {
  before: string;
  match: string;
  after: string;
}

/** null = no match; snippet null = the title matched (the card shows it already). */
export type SearchHit = { snippet: SearchSnippet | null } | null;

const SNIPPET_BEFORE = 24;
const SNIPPET_AFTER = 48;

const graphemes =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** The nearest letter boundary at or before (down) / after (up) an index. */
function boundary(text: string, index: number, direction: "down" | "up"): number {
  if (index <= 0) return 0;
  if (index >= text.length) return text.length;
  if (!graphemes) return index;
  let last = 0;
  for (const { index: at } of graphemes.segment(text)) {
    if (at === index) return at;
    if (at > index) return direction === "down" ? last : at;
    last = at;
  }
  return direction === "down" ? last : text.length;
}

function snippetOf(text: string, key: string): SearchSnippet | null {
  const clean = cleanText(text);
  const lower = clean.toLowerCase();
  if (!lower.includes(key)) return null;
  // Lower-casing kept every letter's length (all but a few rare letters, like
  // Turkish İ), so the match's place in `lower` is its place in `clean`. If not, the
  // text's start is shown without a highlight.
  if (lower.length !== clean.length) {
    const stop = boundary(clean, SNIPPET_AFTER, "down");
    return { before: clean.slice(0, stop) + (stop < clean.length ? "…" : ""), match: "", after: "" };
  }
  const at = lower.indexOf(key);
  const end = at + key.length;
  const start = boundary(clean, at - SNIPPET_BEFORE, "up");
  const stop = boundary(clean, end + SNIPPET_AFTER, "down");
  return {
    before: (start > 0 ? "…" : "") + clean.slice(start, at),
    match: clean.slice(at, end),
    after: clean.slice(end, stop) + (stop < clean.length ? "…" : ""),
  };
}

/**
 * Does this map match the search? Its title first (no snippet then), else the first
 * idea — in the map's order — whose text, then note, holds it.
 */
export function searchMindmap(title: string, content: MindmapContent | null, query: string): SearchHit {
  const key = searchKey(query);
  if (!key) return { snippet: null };
  if (searchKey(title).includes(key)) return { snippet: null };
  for (const node of content?.nodes ?? []) {
    for (const text of [node.data.label, node.data.note]) {
      if (!text || !searchKey(text).includes(key)) continue;
      return { snippet: snippetOf(text, key) };
    }
  }
  return null;
}

// ── Sort ────────────────────────────────────────────────────────────────────

export const DASHBOARD_SORTS = ["edited", "created", "title"] as const;
export type DashboardSort = (typeof DASHBOARD_SORTS)[number];
export const SORT_COOKIE = "mindmap-sort";
export const SORT_LABELS: Record<DashboardSort, string> = {
  edited: "Last edited",
  created: "Date created",
  title: "Title",
};

export function parseSort(value: string | undefined | null): DashboardSort {
  return DASHBOARD_SORTS.find((s) => s === value) ?? "edited";
}

// Titles in the reader's language order, numbers by value ("Map 2" before "Map 10"),
// case and accents ignored.
const titleOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Names (tags) in the same order as titles. */
export function compareNames(a: string, b: string): number {
  return titleOrder.compare(a, b);
}

interface Sortable {
  title: string;
  updatedAt: string;
  createdAt: string;
}

/** Newest first for the dates; A→Z for titles (ties: last edited first). */
export function sortMindmaps<T extends Sortable>(list: T[], sort: DashboardSort): T[] {
  const newest = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
  return [...list].sort((a, b) => {
    if (sort === "created") return newest(a.createdAt, b.createdAt) || newest(a.updatedAt, b.updatedAt);
    if (sort === "title") return titleOrder.compare(a.title, b.title) || newest(a.updatedAt, b.updatedAt);
    return newest(a.updatedAt, b.updatedAt);
  });
}

// ── Tag filter ──────────────────────────────────────────────────────────────

const MAX_TAG_FILTER = 20;

/** `?tag=a,b` → ["a", "b"]; the old single `?tag=a` reads as one. */
export function parseTagIds(value: string | undefined | null): string[] {
  if (!value) return [];
  const ids = value
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set(ids)].slice(0, MAX_TAG_FILTER);
}

/** The filter with one tag added or taken away, as `?tag=` writes it (null = none). */
export function toggleTagId(ids: string[], id: string): string | null {
  const next = ids.includes(id) ? ids.filter((t) => t !== id) : [...ids, id];
  return next.length > 0 ? next.join(",") : null;
}
