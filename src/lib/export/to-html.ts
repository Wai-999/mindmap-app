import type { MindmapContent, MindmapNode } from "@/types/mindmap";
import { getChildIds, getRootNodes } from "@/lib/mindmap/tree-utils";

// Export ▸ Web page (2a-12): one self-contained .html file anyone can open in a
// browser — a picture of the map plus the whole outline with notes, folded with
// <details>. Everything from the map is escaped, and the page has no scripts (its
// Content-Security-Policy forbids them too), so a label or note can never run code.

const MYANMAR = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Markdown links to web pages ([text](https://…)) become real links; everything else
// stays text. The address is checked to be http(s) and escaped like any text.
const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function noteHtml(note: string): string {
  let out = "";
  let last = 0;
  for (const m of note.matchAll(LINK)) {
    out += escapeHtml(note.slice(last, m.index));
    out += `<a href="${escapeHtml(m[2])}" rel="noopener noreferrer">${escapeHtml(m[1].replace(/\\([[\]\\])/g, "$1"))}</a>`;
    last = m.index! + m[0].length;
  }
  return out + escapeHtml(note.slice(last));
}

function labelHtml(node: MindmapNode): string {
  const task = node.data.task ? (node.data.task.done ? "☑ " : "☐ ") : "";
  return `${task}${escapeHtml(node.data.label || "Untitled").replace(/\n/g, "<br>")}`;
}

function itemHtml(content: MindmapContent, id: string, seen: Set<string>): string {
  const node = content.nodes.find((n) => n.id === id);
  if (!node || seen.has(id)) return "";
  seen.add(id);
  const children = getChildIds(content.edges, id)
    .map((c) => itemHtml(content, c, seen))
    .join("");
  const note = node.data.note?.trim() ? `<p class="note">${noteHtml(node.data.note.trim())}</p>` : "";
  if (!children && !note) return `<li><span>${labelHtml(node)}</span></li>`;
  return `<li><details open><summary>${labelHtml(node)}</summary>${note}${children ? `<ul>${children}</ul>` : ""}</details></li>`;
}

export function outlineHtml(content: MindmapContent): string {
  const seen = new Set<string>();
  return `<ul class="outline">${getRootNodes(content.nodes, content.edges)
    .map((r) => itemHtml(content, r.id, seen))
    .join("")}</ul>`;
}

export function buildWebPage(input: {
  title: string;
  content: MindmapContent;
  /** The map's picture as a data: URL (SVG or PNG); null leaves it out. */
  picture: string | null;
  exportedAt: Date;
}): string {
  const { title, content, picture, exportedAt } = input;
  const burmese = MYANMAR.test(title) || content.nodes.some((n) => MYANMAR.test(n.data.label));
  const safePicture = picture && /^data:image\/(svg\+xml|png)[;,]/.test(picture) ? picture : null;
  const date = exportedAt.toISOString().slice(0, 10);
  return `<!DOCTYPE html>
<html lang="${burmese ? "my" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; }
body { background: Canvas; color: CanvasText; margin: 0 auto; max-width: 960px; padding: 32px 20px 64px; line-height: 1.6;
  font-family: -apple-system, "Segoe UI", "Noto Sans Myanmar", "Myanmar Sangam MN", "Myanmar Text", Padauk, sans-serif; }
h1 { font-size: 1.6rem; margin: 0 0 4px; }
.meta { color: GrayText; font-size: .85rem; margin: 0 0 24px; }
figure { margin: 0 0 32px; border: 1px solid #8884; border-radius: 12px; overflow: hidden; background: #fff; }
figure img { display: block; width: 100%; height: auto; }
ul { list-style: none; padding-left: 1.25rem; margin: 0; }
ul.outline { padding-left: 0; }
li { margin: 2px 0; }
summary { cursor: pointer; font-weight: 500; }
.note { white-space: pre-wrap; margin: 4px 0 8px; padding: 8px 12px; border-left: 3px solid #8886; color: inherit; opacity: .85; }
a { color: #3b6fe0; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Exported ${date} · ${content.nodes.length} ${content.nodes.length === 1 ? "idea" : "ideas"}</p>
${safePicture ? `<figure><img src="${escapeHtml(safePicture)}" alt="${escapeHtml(`Picture of the map “${title}”`)}"></figure>\n` : ""}<h2>Outline</h2>
${outlineHtml(content)}
</body>
</html>
`;
}
