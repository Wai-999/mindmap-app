// Burmese-safe text matching for Find (2b-5).
//
// The same words can be stored in different ways:
// - Unicode allows two spellings of some letters (ဦ as one code point, or ဥ + ီ;
//   é likewise), so both sides are NFC-normalised;
// - invisible characters (zero-width space/joiners, word joiner, BOM, soft hyphen)
//   are often pasted in from the web or typed by Burmese keyboards between syllables,
//   so they're dropped;
// - case is ignored.
// Matching is a plain substring search on the result (no regular expressions, so
// any typed character is literal). Every position in the normalised text remembers
// which characters of the original it came from, so a match can be highlighted in
// the label exactly as it's shown — never splitting a letter from its marks.

const INVISIBLE = /[\u200B\u200C\u200D\u2060\uFEFF\u00AD]/g;

/** Normalised text, plus for each of its characters the original range it came from. */
export interface PreparedText {
  norm: string;
  starts: number[];
  ends: number[];
}

type Segmenter = { segment(text: string): Iterable<{ segment: string; index: number }> };
let graphemes: Segmenter | null | undefined;
function graphemeSegmenter(): Segmenter | null {
  if (graphemes === undefined) {
    const Ctor = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
    graphemes = Ctor ? new Ctor(undefined, { granularity: "grapheme" }) : null;
  }
  return graphemes;
}

function normalizePiece(piece: string): string {
  return piece.normalize("NFC").replace(INVISIBLE, "").toLowerCase();
}

// Labels are searched again on every keystroke; the same few hundred strings each time.
const cache = new Map<string, PreparedText>();
const CACHE_MAX = 5000;

/**
 * Normalises `text` one user-perceived character (grapheme) at a time: NFC and case
 * changes never reach across one, so each piece maps back to its own original range.
 */
export function prepareText(text: string): PreparedText {
  const hit = cache.get(text);
  if (hit) return hit;
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const add = (piece: string, index: number) => {
    const n = normalizePiece(piece);
    for (let i = 0; i < n.length; i++) {
      starts.push(index);
      ends.push(index + piece.length);
    }
    parts.push(n);
  };
  const seg = graphemeSegmenter();
  if (seg) {
    for (const { segment, index } of seg.segment(text)) add(segment, index);
  } else {
    let index = 0;
    for (const ch of text) {
      add(ch, index);
      index += ch.length;
    }
  }
  const prepared = { norm: parts.join(""), starts, ends };
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(text, prepared);
  return prepared;
}

/** The query as it's compared: "" means there's nothing to look for. */
export function normalizeQuery(query: string): string {
  return prepareText(query).norm;
}

/** Whether `text` contains the (already normalised) query. */
export function containsQuery(text: string, normQuery: string): boolean {
  return normQuery !== "" && prepareText(text).norm.includes(normQuery);
}

/** Every place the query appears in `text`, as [start, end) offsets into `text` itself. */
export function findInText(text: string, query: string): Array<[number, number]> {
  const q = normalizeQuery(query);
  if (!q) return [];
  const { norm, starts, ends } = prepareText(text);
  const found: Array<[number, number]> = [];
  for (let at = norm.indexOf(q); at !== -1; at = norm.indexOf(q, at + q.length)) {
    found.push([starts[at], ends[at + q.length - 1]]);
  }
  return found;
}
