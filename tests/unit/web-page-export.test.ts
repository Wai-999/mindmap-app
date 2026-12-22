import { describe, it, expect } from "vitest";

import { buildWebPage, noteHtml } from "@/lib/export/to-html";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const node = (id: string, label: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label, ...data },
});
const edge = (s: string, t: string, link = false): MindmapEdge => ({
  id: `e_${s}_${t}`,
  source: s,
  target: t,
  ...(link ? { data: { kind: "link" as const } } : {}),
});

const content = {
  nodes: [
    node("r", "စာမေးပွဲ <Exams>"),
    node("a", "Grammar", { note: "Read [BBC](https://www.bbc.com/burmese) & practise\nevery day", task: { done: false } }),
    node("a1", 'Particles "x"', { task: { done: true } }),
    node("s", "<script>alert(1)</script>", { sticky: true }),
  ],
  edges: [edge("r", "a"), edge("a", "a1"), edge("a1", "s", true)],
};
const page = () =>
  buildWebPage({ title: "My <map>", content, picture: "data:image/svg+xml;charset=utf-8,%3Csvg%3E", exportedAt: new Date("2026-12-21T10:00:00Z") });

describe("web page export", () => {
  it("is one page with no scripts, and its security policy forbids them", () => {
    const html = page();
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain(`content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"`);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("<title>My &lt;map&gt;</title>");
    // Text and background follow the reader's light/dark setting together.
    expect(html).toContain("background: Canvas; color: CanvasText;");
  });

  it("has the picture and the whole outline, folded with details, notes and to-dos included", () => {
    const html = page();
    expect(html).toContain('<img src="data:image/svg+xml;charset=utf-8,%3Csvg%3E"');
    expect(html).toContain(
      '<li><details open><summary>စာမေးပွဲ &lt;Exams&gt;</summary><ul><li><details open><summary>☐ Grammar</summary><p class="note">',
    );
    expect(html).toContain("<li><span>☑ Particles &quot;x&quot;</span></li>");
    // A plain link doesn't nest the sticky note under Particles: it's its own item.
    expect(html).toMatch(/<\/ul><\/details><\/li><li><span>&lt;script&gt;/);
    expect(html).toContain("Exported 2026-12-21 · 4 ideas");
    expect(html).toContain('<html lang="my">');
  });

  it("note links to web pages are real links; anything else stays text", () => {
    expect(noteHtml("Read [BBC](https://www.bbc.com/burmese) & practise")).toBe(
      'Read <a href="https://www.bbc.com/burmese" rel="noopener noreferrer">BBC</a> &amp; practise',
    );
    expect(noteHtml("[x](javascript:alert(1))")).toBe("[x](javascript:alert(1))");
    expect(noteHtml('[a"b](https://e.com/?q="x")')).toBe(
      '<a href="https://e.com/?q=&quot;x&quot;" rel="noopener noreferrer">a&quot;b</a>',
    );
  });

  it("only takes a picture that is an image data address", () => {
    const html = buildWebPage({ title: "T", content, picture: "https://evil.example/x.svg", exportedAt: new Date() });
    expect(html).not.toContain("<figure>");
    const none = buildWebPage({ title: "Trip", content: { nodes: [node("x", "Flights")], edges: [] }, picture: null, exportedAt: new Date() });
    expect(none).not.toContain("<figure>");
    expect(none).toContain('<html lang="en">');
    expect(none).toContain("1 idea</p>");
  });
});
