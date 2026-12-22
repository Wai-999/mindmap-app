import { describe, it, expect } from "vitest";

import { detectImportKind, prepareImport, MAX_IMPORT_IDEAS, MAX_IMPORT_LINES, PREVIEW_ROWS } from "@/lib/export/import-text";
import { exportToJson } from "@/lib/export/to-json";
import { isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { createMindmapSchema } from "@/lib/validations/mindmap";
import type { MindmapContent, MindmapEdge, MindmapNode } from "@/types/mindmap";

const idea = (id: string, label: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label, ...data },
});
const line = (source: string, target: string): MindmapEdge => ({ id: `e_${source}_${target}`, type: "mindmapEdge", source, target });

describe("detectImportKind (2b-15)", () => {
  it("a .json file is a backup; .md / .markdown / .txt are outlines, whatever they start with", () => {
    expect(detectImportKind("- a", "map.json")).toBe("json");
    expect(detectImportKind("{ not json", "notes.MD")).toBe("outline");
    expect(detectImportKind("{x}", "a.markdown")).toBe("outline");
    expect(detectImportKind("{x}", "a.txt")).toBe("outline");
  });

  it("pasted text that starts like a JSON object is a backup; anything else an outline", () => {
    expect(detectImportKind('  \n {"nodes": []}')).toBe("json");
    expect(detectImportKind("[ ] a task")).toBe("outline");
    expect(detectImportKind("- a\n{b}")).toBe("outline");
    expect(detectImportKind("{x}", "noextension")).toBe("json");
  });
});

describe("prepareImport (2b-15)", () => {
  it("an outline: counts, skipped lines, a preview with tasks, and its first idea as the title", () => {
    const p = prepareImport("# ခရီး Trip\n- [x] လက်မှတ် Tickets\n- [ ] Hotel\n---\n- Budget\n\n## Relationships\n\n- Hotel → Budget");
    expect(p.kind).toBe("outline");
    expect(p.ideas).toBe(4);
    expect(p.links).toBe(1);
    expect(p.skipped).toBe(1);
    expect(p.repaired).toBe(0);
    expect(p.title).toBe("ခရီး Trip");
    expect(p.preview).toEqual([
      { depth: 0, label: "ခရီး Trip" },
      { depth: 1, label: "လက်မှတ် Tickets", task: "done" },
      { depth: 1, label: "Hotel", task: "open" },
      { depth: 1, label: "Budget" },
    ]);
  });

  it("a file's name is the title (Export all's .mindmap.json too); a backup's own title comes first", () => {
    expect(prepareImport("- a", "My_trip notes.md").title).toBe("My trip notes");
    const content: MindmapContent = { nodes: [idea("r", "Root")], edges: [] };
    const backup = exportToJson("ငွေ Budget", content);
    expect(prepareImport(backup, "ignored.json").title).toBe("ငွေ Budget");
    expect(prepareImport(JSON.stringify(content), "Trip.mindmap.json").title).toBe("Trip");
    expect(prepareImport(JSON.stringify(content)).title).toBe("Root");
  });

  it("a title is cut within the server's 200 (UTF-16) between whole letters, and is never empty", () => {
    const long = prepareImport(`- ${"ကို".repeat(150)}`).title;
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long.endsWith("ကို…")).toBe(true);
    const emoji = prepareImport(`- ${"😀".repeat(150)}`).title;
    expect(emoji.length).toBeLessThanOrEqual(200);
    expect(emoji.endsWith("😀…")).toBe(true);
    expect(createMindmapSchema.safeParse({ title: long }).success).toBe(true);
    const unnamed = JSON.stringify({ nodes: [idea("p", "", { imageOnly: true })], edges: [] });
    expect(prepareImport(unnamed).title).toBe("Image");
  });

  it("a backup is repaired on import and says how much (normalizeForest)", () => {
    const broken: MindmapContent = {
      nodes: [idea("a", "A"), idea("b", "B"), idea("c", "C")],
      edges: [line("a", "b"), line("c", "b"), line("b", "b"), line("a", "gone")],
    };
    const p = prepareImport(JSON.stringify(broken));
    expect(p.kind).toBe("json");
    expect(p.repaired).toBe(3);
    expect(p.content.nodes).toEqual(broken.nodes);
    expect(p.content.edges).toEqual([line("a", "b"), { ...line("c", "b"), data: { kind: "link" } }]);
    expect(p.links).toBe(1);
    expect(p.content.edges.filter(isHierarchyEdge)).toHaveLength(1);
  });

  it("the preview shows the first ideas only, with long labels cut", () => {
    const p = prepareImport(Array.from({ length: 12 }, (_, i) => `- ${i}${"x".repeat(i === 0 ? 100 : 0)}`).join("\n"));
    expect(p.preview).toHaveLength(PREVIEW_ROWS);
    expect(p.ideas).toBe(12);
    expect([...p.preview[0].label]).toHaveLength(80);
    expect(p.preview[0].label.endsWith("…")).toBe(true);
  });

  it("says plainly what's wrong", () => {
    expect(() => prepareImport("{ broken")).toThrow("That doesn't look like valid JSON.");
    expect(() => prepareImport('{"nodes": 1}')).toThrow("This JSON doesn't match the expected mindmap format.");
    expect(() => prepareImport('{"nodes": [], "edges": []}')).toThrow("That backup has no ideas in it.");
    expect(() => prepareImport("---")).toThrow("Nothing to import — no ideas found in that text.");
    const tooMany = Array.from({ length: MAX_IMPORT_IDEAS + 1 }, (_, i) => `- ${i}`).join("\n");
    expect(() => prepareImport(tooMany)).toThrow(`That's ${MAX_IMPORT_IDEAS + 1} ideas — a map can hold up to 2000.`);
  });

  it("at most 4000 lines: an outline whose Relationships list goes past that is refused", () => {
    // 100 main ideas and a link between as many pairs of them as asked for.
    const withLinks = (count: number) => {
      const ideas = Array.from({ length: 100 }, (_, i) => `- n${i}`);
      const links: string[] = [];
      for (let a = 0; a < 100 && links.length < count; a++) {
        for (let b = a + 1; b < 100 && links.length < count; b++) links.push(`- n${a} — n${b}`);
      }
      return [...ideas, "", "## Relationships", "", ...links].join("\n");
    };
    expect(prepareImport(withLinks(MAX_IMPORT_LINES)).links).toBe(MAX_IMPORT_LINES);
    expect(() => prepareImport(withLinks(MAX_IMPORT_LINES + 1))).toThrow(
      `That's ${MAX_IMPORT_LINES + 1} lines — a map can hold up to 4000.`,
    );
  });

  it("an outline of exactly 2000 ideas is fine", () => {
    const most = Array.from({ length: MAX_IMPORT_IDEAS }, (_, i) => `- ${i}`).join("\n");
    expect(prepareImport(most).ideas).toBe(MAX_IMPORT_IDEAS);
  });
});

describe("createMindmapSchema.content (2b-15)", () => {
  it("is optional, and takes what a save would take", () => {
    expect(createMindmapSchema.safeParse({}).success).toBe(true);
    const content = { nodes: [idea("r", "Root", { shape: "future-shape" as never })], edges: [line("r", "r")] };
    const parsed = createMindmapSchema.safeParse({ title: "T", content });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.content?.nodes[0].data.shape).toBe("future-shape");
  });

  it("rejects content a save would reject", () => {
    expect(createMindmapSchema.safeParse({ content: { nodes: "x", edges: [] } }).success).toBe(false);
    const tooMany = { nodes: Array.from({ length: 2001 }, (_, i) => idea(`n${i}`, "x")), edges: [] };
    expect(createMindmapSchema.safeParse({ content: tooMany }).success).toBe(false);
  });
});
