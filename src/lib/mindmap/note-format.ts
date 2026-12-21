// The note toolbar's edits (2b-6): plain Markdown text in, text and the new selection
// out — so the buttons are undoable like typing and work the same everywhere.

export interface TextEdit {
  text: string;
  start: number;
  end: number;
}

/**
 * Bold/italic: wraps the selection in `marker` ("**" or "*"), or unwraps it when it's
 * already wrapped. With nothing selected, inserts `placeholder` wrapped and selects
 * it, so typing replaces it. Stars are counted, so italic on bold text adds italic
 * (***word***) rather than taking a star off the bold.
 */
export function toggleWrap(text: string, start: number, end: number, marker: string, placeholder: string): TextEdit {
  const m = marker.length;
  const selected = text.slice(start, end);
  const has = (stars: number) => (m === 2 ? stars >= 2 : stars % 2 === 1);
  // Wrapped with the stars inside the selection: **word** selected.
  const inside = Math.min(leadingStars(selected), leadingStars([...selected].reverse().join("")));
  if (selected.length > 2 * inside && has(inside)) {
    const inner = selected.slice(m, -m);
    return { text: text.slice(0, start) + inner + text.slice(end), start, end: start + inner.length };
  }
  // Wrapped with the stars just outside the selection: **[word]**.
  const outside = Math.min(leadingStars([...text.slice(0, start)].reverse().join("")), leadingStars(text.slice(end)));
  if (selected && has(outside)) {
    return { text: text.slice(0, start - m) + selected + text.slice(end + m), start: start - m, end: end - m };
  }
  const inner = selected || placeholder;
  return {
    text: text.slice(0, start) + marker + inner + marker + text.slice(end),
    start: start + m,
    end: start + m + inner.length,
  };
}

function leadingStars(text: string): number {
  let n = 0;
  while (text[n] === "*") n++;
  return n;
}

/** Bulleted list: adds "- " to every selected line, or takes it off when all have it. */
export function toggleList(text: string, start: number, end: number): TextEdit {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = text.indexOf("\n", end > start && text[end - 1] === "\n" ? end - 1 : end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const isItem = (l: string) => /^\s*[-*+] /.test(l);
  const remove = lines.every((l) => isItem(l) || l.trim() === "") && lines.some(isItem);
  const changed = lines.map((l) => (remove ? l.replace(/^(\s*)[-*+] /, "$1") : l.trim() === "" ? l : `- ${l}`));
  const block = changed.join("\n");
  const next = text.slice(0, lineStart) + block + text.slice(lineEnd);
  if (start === end) {
    const caret = Math.max(lineStart, start + (block.length - (lineEnd - lineStart)));
    return { text: next, start: caret, end: caret };
  }
  return { text: next, start: lineStart, end: lineStart + block.length };
}

/**
 * Puts a block (a table, a formula) on lines of its own at the cursor, replacing any
 * selection, with a blank line around it so Markdown sees it as its own block. The
 * first `select` text inside the block is selected, ready to type over.
 */
export function insertBlock(text: string, start: number, end: number, block: string, select?: string): TextEdit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" ? "" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const at = before.length + lead.length;
  const next = before + lead + block + trail + after;
  const offset = select ? block.indexOf(select) : -1;
  return offset === -1
    ? { text: next, start: at + block.length, end: at + block.length }
    : { text: next, start: at + offset, end: at + offset + select!.length };
}

export const TABLE_SNIPPET = "| Heading | Heading |\n| --- | --- |\n| Cell | Cell |";

/**
 * Formulas for economics notes. `select` is the placeholder selected after inserting —
 * the first match in the block, so it must not appear earlier (e.g. inside \frac). Each is display maths ($$ … $$ on its own lines);
 * `$$…$$` also works inside a sentence. A single $ stays a plain dollar sign, so
 * "$100 and $200" is never read as maths.
 */
export const MATH_SNIPPETS: Array<{ label: string; tex: string; select?: string }> = [
  { label: "Fraction", tex: "\\frac{x}{y}", select: "x" },
  { label: "Elasticity", tex: "E_d = \\frac{\\%\\Delta Q}{\\%\\Delta P}" },
  { label: "Growth rate", tex: "g = \\frac{Y_t - Y_{t-1}}{Y_{t-1}} \\times 100\\%" },
  { label: "GDP (expenditure)", tex: "Y = C + I + G + (X - M)" },
  { label: "Profit maximum", tex: "MR = MC" },
  { label: "Sum", tex: "\\sum_{i=1}^{n} x_i" },
  { label: "Square root", tex: "\\sqrt{x}", select: "x" },
  { label: "Power / index", tex: "x^{2}", select: "2" },
];

export function mathBlock(tex: string): string {
  return `$$\n${tex}\n$$`;
}
