import { describe, it, expect } from "vitest";

import { exportToMarkdown } from "@/lib/export/to-markdown";
import { importFromMarkdown, importOutline } from "@/lib/export/from-markdown";
import { getRootNode, getRootNodes, getChildIds, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import type { MindmapContent, MindmapNode, MindmapEdge } from "@/types/mindmap";

function makeNode(id: string, label: string): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label } };
}
function makeEdge(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}

describe("exportToMarkdown", () => {
  it("produces one 2-space-indented bullet per node, depth-first", () => {
    const content: MindmapContent = {
      nodes: [makeNode("root", "Root"), makeNode("a", "Child A"), makeNode("a1", "Grandchild")],
      edges: [makeEdge("root", "a"), makeEdge("a", "a1")],
    };

    expect(exportToMarkdown(content)).toBe("- Root\n  - Child A\n    - Grandchild");
  });

  it("returns an empty string when there is no root", () => {
    expect(exportToMarkdown({ nodes: [], edges: [] })).toBe("");
  });

  it("emits each independent primary idea as its own depth-0 bullet run", () => {
    const content: MindmapContent = {
      nodes: [makeNode("root", "Root A"), makeNode("a", "Child A1"), makeNode("root2", "Root B")],
      edges: [makeEdge("root", "a")],
    };

    expect(exportToMarkdown(content)).toBe("- Root A\n  - Child A1\n- Root B");
  });
});

describe("importFromMarkdown", () => {
  it("parses a nested bullet list into a tree", () => {
    const content = importFromMarkdown("- Root\n  - Child A\n    - Grandchild\n  - Child B");
    const root = getRootNode(content.nodes, content.edges)!;
    expect(root.data.label).toBe("Root");

    const childIds = getChildIds(content.edges, root.id);
    expect(childIds).toHaveLength(2);

    const labels = childIds
      .map((id) => content.nodes.find((n) => n.id === id)?.data.label)
      .sort();
    expect(labels).toEqual(["Child A", "Child B"]);
  });

  it("clamps depth jumps of more than one level instead of orphaning the node", () => {
    const content = importFromMarkdown("- Root\n      - Grandchild");
    expect(content.nodes).toHaveLength(2);
    const root = getRootNode(content.nodes, content.edges)!;
    expect(getChildIds(content.edges, root.id)).toHaveLength(1);
  });

  it("plain text without bullets imports too — one idea per line (2b-15)", () => {
    const content = importFromMarkdown("just plain text, no bullets");
    expect(content.nodes.map((n) => n.data.label)).toEqual(["just plain text, no bullets"]);
  });

  it("throws a clear error when nothing in the text can be an idea", () => {
    expect(() => importFromMarkdown("")).toThrow("Nothing to import — no ideas found in that text.");
    expect(() => importFromMarkdown("---\n- \n```\ncode\n```")).toThrow("Nothing to import");
  });

  it("treats a later literal-zero-indent bullet as a new, independent primary idea", () => {
    const content = importFromMarkdown("- Root A\n  - Child A1\n- Root B");
    const roots = getRootNodes(content.nodes, content.edges);
    expect(roots.map((n) => n.data.label).sort()).toEqual(["Root A", "Root B"]);

    const rootA = roots.find((n) => n.data.label === "Root A")!;
    expect(getChildIds(content.edges, rootA.id)).toHaveLength(1);
    const rootB = roots.find((n) => n.data.label === "Root B")!;
    expect(getChildIds(content.edges, rootB.id)).toHaveLength(0);
  });

  it("round-trips a multi-root forest: export then re-import preserves the root count", () => {
    const original: MindmapContent = {
      nodes: [
        makeNode("root", "Root A"),
        makeNode("a", "Child A1"),
        makeNode("root2", "Root B"),
        makeNode("b", "Child B1"),
      ],
      edges: [makeEdge("root", "a"), makeEdge("root2", "b")],
    };

    const reimported = importFromMarkdown(exportToMarkdown(original));
    expect(getRootNodes(reimported.nodes, reimported.edges)).toHaveLength(2);
  });

  it("round-trips: export then re-import reproduces the same labels and structure", () => {
    const original: MindmapContent = {
      nodes: [
        makeNode("root", "Trip planning"),
        makeNode("a", "Flights"),
        makeNode("b", "Hotels"),
        makeNode("a1", "Book by Friday"),
      ],
      edges: [makeEdge("root", "a"), makeEdge("root", "b"), makeEdge("a", "a1")],
    };

    const reimported = importFromMarkdown(exportToMarkdown(original));

    const originalLabels = original.nodes.map((n) => n.data.label).sort();
    const reimportedLabels = reimported.nodes.map((n) => n.data.label).sort();
    expect(reimportedLabels).toEqual(originalLabels);

    const newRoot = getRootNode(reimported.nodes, reimported.edges)!;
    expect(getChildIds(reimported.edges, newRoot.id)).toHaveLength(2);

    const flightsId = reimported.nodes.find((n) => n.data.label === "Flights")!.id;
    expect(getChildIds(reimported.edges, flightsId)).toHaveLength(1);
  });
});

// ─── 2b-15: notes, tasks, Burmese, round trips ───────────────────────────────

type Row = { depth: number; label: string; note?: string; task?: boolean };
function outline(content: MindmapContent): Row[] {
  const rows: Row[] = [];
  walkForestPreOrder(content.nodes, content.edges, (n, depth) =>
    rows.push({
      depth,
      label: n.data.label,
      ...(n.data.note ? { note: n.data.note } : {}),
      ...(n.data.task ? { task: n.data.task.done } : {}),
    }),
  );
  return rows;
}
function idea(id: string, label: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label, ...data } };
}

const burmeseMap: MindmapContent = {
  nodes: [
    idea("r", "ငွေကြေး Money", { note: "ပထမ စာပိုဒ် **bold**\n\n- list in a note\n# heading in a note\n```\ncode();\n```" }),
    idea("a", "ခရီး Trip", { task: { done: false } }),
    idea("a1", "လေယာဉ်လက်မှတ်\nFlights", { task: { done: true }, note: "by Friday" }),
    idea("b", "Odd *chars* _x_ [y] `z` \\ C:\\path"),
    idea("s", "Sticky ကပ်စာ"),
  ],
  edges: [
    makeEdge("r", "a"),
    makeEdge("a", "a1"),
    makeEdge("r", "b"),
    { id: "l1", type: "mindmapEdge", source: "a1", target: "b", data: { kind: "link", endMarker: "arrow", label: "then" } },
    { id: "l2", type: "mindmapEdge", source: "s", target: "r", data: { kind: "link" } },
  ],
};

describe("Markdown notes and tasks (2b-15)", () => {
  it("writes tasks as check boxes and notes as quoted lines under their idea", () => {
    const md = exportToMarkdown(burmeseMap);
    expect(md.split("\n").slice(0, 12)).toEqual([
      "- ငွေကြေး Money",
      "  > ပထမ စာပိုဒ် **bold**",
      "  >",
      "  > - list in a note",
      "  > # heading in a note",
      "  > ```",
      "  > code();",
      "  > ```",
      "  - [ ] ခရီး Trip",
      "    - [x] လေယာဉ်လက်မှတ်<br>Flights",
      "      > by Friday",
      "  - Odd \\*chars\\* \\_x\\_ \\[y\\] \\`z\\` \\\\ C:\\\\path",
    ]);
  });

  it("a picture or file idea with no text is named what it is", () => {
    const md = exportToMarkdown({ nodes: [idea("p", "", { imageOnly: true }), idea("f", " ", { fileOnly: true }), idea("u", "")], edges: [] });
    expect(md).toBe("- Image\n- File\n- Untitled");
  });

  it("round-trips a Burmese + English map: structure, two-line labels, notes, tasks and links", () => {
    const back = importFromMarkdown(exportToMarkdown(burmeseMap));
    expect(outline(back)).toEqual(outline(burmeseMap));
    const links = back.edges.filter((e) => !isHierarchyEdge(e));
    const label = (id: string) => back.nodes.find((n) => n.id === id)!.data.label;
    expect(links.map((e) => [label(e.source), label(e.target), e.data?.endMarker ?? null, e.data?.label ?? null])).toEqual([
      ["လေယာဉ်လက်မှတ်\nFlights", "Odd *chars* _x_ [y] `z` \\ C:\\path", "arrow", "then"],
      ["Sticky ကပ်စာ", "ငွေကြေး Money", null, null],
    ]);
  });

  it("links: an empty picture idea is named “Image” there too; escaped names are found on either end", () => {
    const content: MindmapContent = {
      nodes: [idea("r", "Root"), idea("p", "", { imageOnly: true }), idea("x", "*Star* idea"), idea("g", "Goal")],
      edges: [
        makeEdge("r", "p"),
        makeEdge("r", "x"),
        makeEdge("r", "g"),
        { id: "l1", type: "mindmapEdge", source: "p", target: "g", data: { kind: "link" } },
        { id: "l2", type: "mindmapEdge", source: "x", target: "g", data: { kind: "link", endMarker: "arrow" } },
      ],
    };
    const md = exportToMarkdown(content);
    expect(md.split("\n").slice(-2)).toEqual(["- Image — Goal", "- \\*Star\\* idea → Goal"]);
    const back = importFromMarkdown(md);
    const label = (id: string) => back.nodes.find((n) => n.id === id)!.data.label;
    expect(
      back.edges.filter((e) => !isHierarchyEdge(e)).map((e) => [label(e.source), label(e.target), e.data?.endMarker ?? null]),
    ).toEqual([
      ["Image", "Goal", null],
      ["*Star* idea", "Goal", "arrow"],
    ]);
  });

  it("finds a link's ends whatever Unicode form the appendix was typed in", () => {
    const decomposed = "ဦးစီး".normalize("NFD");
    const back = importFromMarkdown(`- ဦးစီး\n- Team\n\n## Relationships\n\n- ${decomposed} → Team`);
    expect(back.edges.filter((e) => !isHierarchyEdge(e))).toHaveLength(1);
  });

  it("a note's blank lines at its start and end aren't written", () => {
    expect(exportToMarkdown({ nodes: [idea("r", "Root", { note: "\n\nfirst\n\n  \n" })], edges: [] })).toBe("- Root\n  > first");
  });

  it("round-trips twice to the same text", () => {
    const once = exportToMarkdown(burmeseMap);
    expect(exportToMarkdown(importFromMarkdown(once))).toBe(once);
  });

  it("reads a forgiving outline: Burmese numbering, headings, plain notes, check boxes", () => {
    const { content, skipped } = importOutline(
      ["# စာမေးပွဲ", "၁။ သဒ္ဒါ Grammar", "   remember particles", "၂။ [x] စာစီ Essays", "---", "- [ ] Revise"].join("\n"),
    );
    expect(outline(content)).toEqual([
      { depth: 0, label: "စာမေးပွဲ" },
      { depth: 1, label: "သဒ္ဒါ Grammar", note: "remember particles" },
      { depth: 1, label: "စာစီ Essays", task: true },
      { depth: 1, label: "Revise", task: false },
    ]);
    expect(skipped).toBe(1);
  });

  it("each main idea gets its own colour, as typed ones do; trees stack in list order", () => {
    const content = importFromMarkdown("- One\n  - a\n- Two\n- Three");
    const roots = getRootNodes(content.nodes, content.edges);
    expect(new Set(roots.map((r) => r.data.color)).size).toBe(3);
    const y = (label: string) => content.nodes.find((n) => n.data.label === label)!.position.y;
    expect(y("One")).toBeLessThan(y("Two"));
    expect(y("Two")).toBeLessThan(y("Three"));
  });
});
