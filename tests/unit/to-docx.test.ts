// @vitest-environment node
//
// docx/to-docx.ts touches no DOM APIs, and jsdom's own Blob shim in this environment
// has no .arrayBuffer()/.text()/.stream() at all — running this file under Node's
// environment instead gets a fully-featured native Blob to actually read the output.
import { describe, it, expect } from "vitest";
import JSZip from "jszip";

import { exportToDocx } from "@/lib/export/to-docx";
import type { MindmapNode, MindmapEdge } from "@/types/mindmap";

function makeNode(id: string, label: string): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label } };
}
function makeEdge(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}

// .docx is a zip container — assert on structure (heading count, presence of every
// node's text) rather than deep XML content, which is the practical ceiling for
// testing a binary Office format without a full round-trip parser.
async function readDocumentXml(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")?.async("string");
  if (!xml) throw new Error("word/document.xml missing from docx output");
  return xml;
}

describe("exportToDocx", () => {
  it("produces a valid, non-empty docx blob", async () => {
    const nodes = [makeNode("root", "Root Idea")];
    const blob = await exportToDocx("Test", { nodes, edges: [] });

    expect(blob.size).toBeGreaterThan(0);
    const xml = await readDocumentXml(blob);
    expect(xml).toContain("Root Idea");
  });

  it("uses one Heading1 per primary idea, not a hard section break, for a multi-root forest", async () => {
    const nodes = [makeNode("root1", "First Idea"), makeNode("root2", "Second Idea")];
    const blob = await exportToDocx("Test", { nodes, edges: [] });
    const xml = await readDocumentXml(blob);

    const heading1Count = (xml.match(/Heading1/g) ?? []).length;
    expect(heading1Count).toBe(2);
    expect(xml).toContain("First Idea");
    expect(xml).toContain("Second Idea");
    // No hard section break — exactly one <w:sectPr> (the doc's own trailing section
    // properties), not one per root.
    expect((xml.match(/<w:sectPr/g) ?? []).length).toBe(1);
  });

  it("maps depth to increasing heading levels for a nested tree", async () => {
    const nodes = [makeNode("root", "Root"), makeNode("a", "Child"), makeNode("a1", "Grandchild")];
    const edges = [makeEdge("root", "a"), makeEdge("a", "a1")];
    const blob = await exportToDocx("Test", { nodes, edges });
    const xml = await readDocumentXml(blob);

    expect(xml).toContain("Heading1");
    expect(xml).toContain("Heading2");
    expect(xml).toContain("Heading3");
  });

  it("produces a single empty paragraph for an empty mindmap, without throwing", async () => {
    const blob = await exportToDocx("Empty", { nodes: [], edges: [] });
    expect(blob.size).toBeGreaterThan(0);
  });

  it("ends with a Relationships section listing the link lines — only when there are any (2b-3)", async () => {
    const nodes = [makeNode("g", "Grammar"), makeNode("v", "ဝေါဟာရ Vocabulary"), makeNode("p", "Past papers")];
    const plain = await readDocumentXml(await exportToDocx("Test", { nodes, edges: [makeEdge("g", "v")] }));
    expect(plain).not.toContain("Relationships");

    const edges: MindmapEdge[] = [
      makeEdge("g", "v"),
      { ...makeEdge("v", "p"), data: { kind: "link", endMarker: "arrow", label: "ပြီးရင် then" } },
    ];
    const xml = await readDocumentXml(await exportToDocx("Test", { nodes, edges }));
    expect(xml).toContain("Relationships");
    expect(xml).toContain("• ဝေါဟာရ Vocabulary → Past papers (“ပြီးရင် then”)");
    expect(xml.indexOf("Relationships")).toBeGreaterThan(xml.indexOf("Past papers"));
  });

  // ─── 2b-15: tasks, notes, line breaks ───────────────────────────────────────
  // Each paragraph as [style or indent, its text] — runs joined, a line break as \n.
  // An empty paragraph is written <w:p/>: read as ["plain", ""].
  function paragraphs(xml: string): [string, string][] {
    return Array.from(xml.matchAll(/<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g), ([, body = ""]) => {
      const style = /w:pStyle w:val="([^"]+)"/.exec(body)?.[1];
      const indent = /w:ind w:left="(\d+)"/.exec(body)?.[1];
      const text = Array.from(body.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:br\/>/g), (m) => (m[0] === "<w:br/>" ? "\n" : m[1])).join("");
      return [style ?? (indent ? `indent ${indent}` : "plain"), text] as [string, string];
    });
  }

  it("a task's title starts with its check box; a note follows as paragraphs (2b-15)", async () => {
    const nodes: MindmapNode[] = [
      { ...makeNode("r", "ငွေကြေး Money"), data: { label: "ငွေကြေး Money", note: "ပထမ စာပိုဒ်\n\n  \nsecond paragraph" } },
      { ...makeNode("a", "Open task"), data: { label: "Open task", task: { done: false } } },
      { ...makeNode("b", "Done task"), data: { label: "Done task", task: { done: true }, note: "noted" } },
    ];
    const xml = await readDocumentXml(await exportToDocx("Test", { nodes, edges: [makeEdge("r", "a"), makeEdge("r", "b")] }));
    expect(paragraphs(xml)).toEqual([
      ["Heading1", "ငွေကြေး Money"],
      ["plain", "ပထမ စာပိုဒ်"],
      ["plain", "second paragraph"],
      ["Heading2", "☐ Open task"],
      ["Heading2", "☑ Done task"],
      ["plain", "noted"],
    ]);
  });

  it("deeper than the headings, a note is indented under its bullet", async () => {
    const ids = ["d0", "d1", "d2", "d3", "d4", "d5", "d6"];
    const nodes = ids.map((id) => makeNode(id, id));
    nodes[6] = { ...nodes[6], data: { label: "d6", note: "deep note", task: { done: true } } };
    const edges = ids.slice(1).map((id, i) => makeEdge(ids[i], id));
    const xml = await readDocumentXml(await exportToDocx("Test", { nodes, edges }));
    expect(paragraphs(xml).slice(-2)).toEqual([
      ["indent 2160", "• ☑ d6"],
      ["indent 2520", "deep note"],
    ]);
  });

  it("a line break inside an idea stays a line break; an empty picture idea is \"Image\"", async () => {
    const nodes: MindmapNode[] = [
      makeNode("r", "ပထမ\nဒုတိယ"),
      { ...makeNode("p", ""), data: { label: "", imageOnly: true } },
    ];
    const xml = await readDocumentXml(await exportToDocx("Test", { nodes, edges: [makeEdge("r", "p")] }));
    expect(paragraphs(xml)).toEqual([
      ["Heading1", "ပထမ\nဒုတိယ"],
      ["Heading2", "Image"],
    ]);
  });
});
