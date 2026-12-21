import { describe, it, expect, beforeEach } from "vitest";

import {
  canDropOnCanvas,
  outlinePayload,
  routeForeignPaste,
  singleUrl,
  sourceLinks,
  sourcesNote,
  urlItem,
} from "@/lib/mindmap/paste-text";
import { NODE_COLORS } from "@/lib/mindmap/defaults";
import { getChildIds, getParentId, getRootNodes } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const png = () => new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" });

describe("links", () => {
  it("a single http(s) address only", () => {
    expect(singleUrl("  https://example.com/a?b=1 \n")).toBe("https://example.com/a?b=1");
    expect(singleUrl("http://x.org")).toBe("http://x.org/");
    expect(singleUrl("see https://example.com")).toBeNull();
    expect(singleUrl("https://a.com https://b.com")).toBeNull();
    expect(singleUrl("javascript:alert(1)")).toBeNull();
    expect(singleUrl("ftp://files.org/x")).toBeNull();
  });

  it("a link becomes an idea with a readable name (Burmese decoded) and the address in its note", () => {
    const item = urlItem("https://my.wikipedia.org/wiki/%E1%80%99%E1%80%BC%E1%80%94%E1%80%BA%E1%80%99%E1%80%AC");
    expect(item.label).toBe("my.wikipedia.org/wiki/မြန်မာ");
    expect(item.note).toBe(
      "[https://my.wikipedia.org/wiki/မြန်မာ](https://my.wikipedia.org/wiki/%E1%80%99%E1%80%BC%E1%80%94%E1%80%BA%E1%80%99%E1%80%AC)",
    );
    // A malformed escape is shown as it is rather than failing.
    expect(urlItem("https://e.com/100%").note).toBe("[https://e.com/100%](https://e.com/100%)");
    expect(urlItem("https://www.example.com/").label).toBe("example.com");
    expect(urlItem(`https://example.com/${"a".repeat(200)}`).label).toHaveLength(80);
    expect(urlItem("https://en.wikipedia.org/wiki/Foo_(bar)").note).toBe(
      "[https://en.wikipedia.org/wiki/Foo_(bar)](https://en.wikipedia.org/wiki/Foo_%28bar%29)",
    );
  });

  it("source links from copied web content: web links only, once each, at most 10", () => {
    const html = `<p>Read <a href="https://www.bbc.com/burmese">BBC</a>, <a href="https://bbc.com/x">x</a>
      <a href="/relative">rel</a> <a href="javascript:alert(1)">bad</a> <a href="mailto:a@b.c">m</a>
      <a href="https://www.bbc.com/burmese">again</a></p>`;
    expect(sourceLinks(html)).toEqual([
      { url: "https://www.bbc.com/burmese", domain: "bbc.com" },
      { url: "https://bbc.com/x", domain: "bbc.com" },
    ]);
    expect(sourceLinks(html, "https://bbc.com/x").map((l) => l.url)).toEqual(["https://www.bbc.com/burmese"]);
    const many = Array.from({ length: 15 }, (_, i) => `<a href="https://s${i}.org/">${i}</a>`).join("");
    expect(sourceLinks(many)).toHaveLength(10);
    expect(sourcesNote(sourceLinks(html))).toBe("Sources: [bbc.com](https://www.bbc.com/burmese) · [bbc.com](https://bbc.com/x)");
  });

  it("reading copied web content never runs it", () => {
    (window as unknown as { __ran?: boolean }).__ran = false;
    sourceLinks(`<img src=x onerror="window.__ran = true"><script>window.__ran = true</script><a href="https://a.org">a</a>`);
    expect((window as unknown as { __ran?: boolean }).__ran).toBe(false);
  });
});

describe("what a paste from outside becomes", () => {
  it("pictures and files first", () => {
    expect(routeForeignPaste({ files: [png()], text: "", html: "" })).toMatchObject({ kind: "files" });
    // Copy Image in a browser: the picture, with an <img> in the web content.
    expect(routeForeignPaste({ files: [png()], text: "", html: '<img src="https://a.org/p.png">' })?.kind).toBe("files");
  });

  it("text copied from Word/Excel (which add a snapshot picture) stays text", () => {
    const r = routeForeignPaste({ files: [png()], text: "Budget\tTotal", html: "<table><tr><td>Budget</td></tr></table>" });
    expect(r).toMatchObject({ kind: "ideas", items: [{ label: "Budget Total" }] });
  });

  it("a single link: one idea, the link in its note, not repeated as a source", () => {
    const url = "https://example.com/a";
    const r = routeForeignPaste({ files: [], text: url, html: `<a href="${url}">${url}</a>` });
    expect(r).toEqual({ kind: "ideas", skipped: 0, items: [{ depth: 0, label: "example.com/a", note: `[${url}](${url})` }] });
  });

  it("several lines: an outline; links in the copied web content go into the first idea's note", () => {
    const r = routeForeignPaste({
      files: [],
      text: "- စာမေးပွဲ\n  - Grammar\n---",
      html: '<ul><li><a href="https://moe.gov.mm/exams">စာမေးပွဲ</a></li></ul>',
    });
    expect(r).toEqual({
      kind: "ideas",
      skipped: 1,
      items: [
        { depth: 0, label: "စာမေးပွဲ", note: "Sources: [moe.gov.mm](https://moe.gov.mm/exams)" },
        { depth: 1, label: "Grammar" },
      ],
    });
  });

  it("one line: one idea; only web content: its text; nothing usable: nothing", () => {
    expect(routeForeignPaste({ files: [], text: "ကဗျာ Poems", html: "" })).toMatchObject({ items: [{ label: "ကဗျာ Poems" }] });
    expect(routeForeignPaste({ files: [], text: "", html: "<b>Bold idea</b>" })).toMatchObject({ items: [{ label: "Bold idea" }] });
    expect(routeForeignPaste({ files: [], text: "  \n ", html: "" })).toBeNull();
    expect(routeForeignPaste({ files: [], text: "---", html: "" })).toBeNull();
  });

  it("the canvas takes files, links and text dragged in — not other drags", () => {
    expect(canDropOnCanvas(["Files"])).toBe(true);
    expect(canDropOnCanvas(["text/uri-list", "text/plain"])).toBe(true);
    expect(canDropOnCanvas(["application/x-moz-node"])).toBe(false);
    expect(canDropOnCanvas([])).toBe(false);
  });
});

describe("pasted text as ideas", () => {
  const node = (id: string, label: string, color?: string): MindmapNode => ({
    id,
    type: "mindmapNode",
    position: { x: 0, y: 0 },
    data: { label, ...(color ? { color } : {}) },
  });
  let nodes: MindmapNode[];
  let edges: MindmapEdge[];
  beforeEach(() => {
    nodes = [node("r", "Root", NODE_COLORS[0]), node("a", "A", NODE_COLORS[1]), node("b", "B", NODE_COLORS[2])];
    edges = [
      { id: "e_r_a", source: "r", target: "a" },
      { id: "e_r_b", source: "r", target: "b" },
    ];
  });
  const items = [
    { depth: 0, label: "One", note: "n1", task: { done: true } },
    { depth: 1, label: "One.a" },
    { depth: 0, label: "Two" },
  ];

  it("keep their shape, notes and to-dos, laid out left to right", () => {
    const p = outlinePayload(items, nodes, edges, null);
    const [one, oneA, two] = p.nodes;
    expect(p.edges).toEqual([{ id: `e_${one.id}_${oneA.id}`, type: "mindmapEdge", source: one.id, target: oneA.id }]);
    expect(one.data).toMatchObject({ label: "One", note: "n1", task: { done: true } });
    expect(oneA.position.x).toBeGreaterThan(one.position.x);
    expect(getRootNodes(p.nodes, p.edges).map((n) => n.id)).toEqual([one.id, two.id]);
    // Stacked in list order, below the whole of the first item's branch, roots aligned.
    expect(two.position.y).toBeGreaterThan(Math.max(one.position.y, oneA.position.y));
    expect(two.position.x).toBe(one.position.x);
  });

  it("are coloured as if typed in: new main ideas take the next main colours", () => {
    const p = outlinePayload(items, nodes, edges, null);
    expect(p.nodes.map((n) => n.data.color)).toEqual([NODE_COLORS[1], NODE_COLORS[0], NODE_COLORS[2]]);
  });

  it("under a main idea they take the next branch colours; under a branch, its colour", () => {
    const underRoot = outlinePayload(items, nodes, edges, "r");
    expect(underRoot.nodes.map((n) => n.data.color)).toEqual([NODE_COLORS[2], NODE_COLORS[2], NODE_COLORS[3]]);
    expect(underRoot.nodes.every((n) => getParentId(underRoot.edges, n.id) !== "r")).toBe(true); // pasteNodes draws those
    const underA = outlinePayload(items, nodes, edges, "a");
    expect(new Set(underA.nodes.map((n) => n.data.color))).toEqual(new Set([NODE_COLORS[1]]));
    expect(getChildIds(underA.edges, underA.nodes[0].id)).toEqual([underA.nodes[1].id]);
  });
});
