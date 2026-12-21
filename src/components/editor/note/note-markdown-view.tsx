"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

// The full note renderer (2b-6), loaded only when a note is shown (see note-markdown.tsx).
// - GitHub-style Markdown: tables, task lists, strikethrough, bare web addresses.
// - Maths with $$ … $$ (on its own lines for a display formula, or inside a sentence).
//   A single $ is just a dollar sign, so "$100 and $200" stays as typed.
// - A formula KaTeX can't read shows as red source text instead of breaking the note.
// - Raw HTML in a note is never rendered (no rehype-raw), so a pasted <script> or
//   <img onerror> is inert; react-markdown also drops javascript: links.
// - Links open in a new tab (in the desktop app: the system browser) without handing
//   this page to the site they open.

const remarkPlugins = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]] as const;
// rehype-katex catches KaTeX errors itself (it has no throwOnError option) and shows
// the formula's source in red. strict "ignore": no console warnings for Burmese or
// other non-Latin text inside a formula.
const rehypePlugins = [[rehypeKatex, { strict: "ignore" }]] as const;

const components: Components = {
  // `node` is react-markdown's syntax-tree node — not for the DOM.
  a: ({ node, ...props }) => {
    void node;
    return <a {...props} target="_blank" rel="noopener noreferrer" />;
  },
};

export default function NoteMarkdownView({ text }: { text: string }) {
  return (
    <ReactMarkdown
      // Plugin tuples are readonly here; react-markdown's types want mutable arrays.
      remarkPlugins={remarkPlugins as never}
      rehypePlugins={rehypePlugins as never}
      components={components}
    >
      {text}
    </ReactMarkdown>
  );
}
