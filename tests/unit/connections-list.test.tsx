import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { NodeInspectorPanel } from "@/components/editor/inspector/node-inspector-panel";
import { exportToMarkdown } from "@/lib/export/to-markdown";
import { importFromMarkdown } from "@/lib/export/from-markdown";
import { listRelationships, splitRelationships } from "@/lib/export/relationships";
import { routeForeignPaste } from "@/lib/mindmap/paste-text";
import { getLinkedNodes } from "@/lib/mindmap/tree-utils";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import type { MindmapEdge, MindmapEdgeData, MindmapNode } from "@/types/mindmap";

const toastMock = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: toastMock }));

function node(id: string, label = id, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label, ...extra } };
}
function branch(source: string, target: string): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target };
}
function link(source: string, target: string, data: Partial<MindmapEdgeData> = {}): MindmapEdge {
  return { id: `e_${source}_${target}`, type: "mindmapEdge", source, target, data: { kind: "link", ...data } };
}
function load(nodes: MindmapNode[], edges: MindmapEdge[], readOnly = false) {
  useEditorStore.getState().loadMindmap({
    id: "m1",
    title: "Test",
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
    readOnly,
  });
  useHistoryStore.getState().reset();
}
const st = () => useEditorStore.getState();

beforeEach(() => toastMock.mockReset());
afterEach(cleanup);

describe("getLinkedNodes (2b-3)", () => {
  const edges = [
    branch("a", "b"),
    link("a", "x", { endMarker: "arrow", label: "then" }),
    link("y", "a", { endMarker: "arrow" }),
    link("a", "z", { startMarker: "arrow", endMarker: "arrow" }),
    link("w", "a"),
    link("a", "a"),
  ];

  it("lists link lines only, in drawing order, with arrows seen from the idea asked about", () => {
    expect(getLinkedNodes(edges, "a")).toEqual([
      { edgeId: "e_a_x", nodeId: "x", label: "then", pointsToOther: true, pointsToThis: false },
      { edgeId: "e_y_a", nodeId: "y", pointsToOther: false, pointsToThis: true },
      { edgeId: "e_a_z", nodeId: "z", pointsToOther: true, pointsToThis: true },
      { edgeId: "e_w_a", nodeId: "w", pointsToOther: false, pointsToThis: false },
    ]);
    expect(getLinkedNodes(edges, "x")).toEqual([
      { edgeId: "e_a_x", nodeId: "a", label: "then", pointsToOther: false, pointsToThis: true },
    ]);
    expect(getLinkedNodes(edges, "b")).toEqual([]);
  });
});

describe("revealNode", () => {
  beforeEach(() =>
    load(
      [node("r"), node("p", "p", { collapsed: true }), node("c"), node("other"), node("q", "q", { collapsed: true })],
      [branch("r", "p"), branch("p", "c"), branch("other", "q")],
    ),
  );

  it("opens the branches it's hidden in, selects it and asks the canvas to show it — no undo step", () => {
    const seq = st().revealRequest?.seq ?? 0;
    useEditorStore.setState({ selectedEdgeId: "e_r_p" });
    expect(st().revealNode("c")).toBe(true);

    expect(st().nodes.find((n) => n.id === "p")?.data.collapsed).toBe(false);
    expect(st().nodes.find((n) => n.id === "q")?.data.collapsed).toBe(true);
    expect(st().selectedNodeIds).toEqual(["c"]);
    expect(st().selectedEdgeId).toBeNull();
    expect(st().revealRequest).toEqual({ ids: ["c"], seq: seq + 1 });
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it("leaves focus mode only when the idea is outside the focused branch", () => {
    st().setFocusedNode("r");
    st().revealNode("c");
    expect(st().focusedNodeId).toBe("r");
    st().revealNode("other");
    expect(st().focusedNodeId).toBeNull();
  });

  it("an idea already in view changes nothing but the selection; a missing one, nothing at all", () => {
    const before = st().revision;
    st().revealNode("r");
    expect(st().revision).toBe(before);
    expect(st().revealNode("nope")).toBe(false);
    expect(st().selectedNodeIds).toEqual(["r"]);
  });
});

describe("details panel — Connected to (n)", () => {
  const content = () => {
    load(
      [node("a", "ဝေါဟာရ Vocabulary"), node("b", "Grammar"), node("c", ""), node("d", "Lonely")],
      [link("a", "b", { endMarker: "arrow", label: "ပြီးရင် then" }), link("c", "a")],
    );
  };

  it("lists the linked ideas with their labels, and is hidden when there are none", () => {
    content();
    act(() => st().setInspectorNode("a"));
    const { rerender } = render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    const section = screen.getByText("Connected to (2)").closest("section")!;
    const goes = within(section).getAllByTitle(/^Go to/);
    expect(goes.map((b) => b.textContent)).toEqual(["Points to Grammar · ပြီးရင် then", "Linked to Untitled idea"]);

    act(() => st().setInspectorNode("d"));
    rerender(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    expect(screen.queryByText(/Connected to/)).toBeNull();
  });

  it("clicking one goes to that idea and keeps the panel on this one", () => {
    content();
    act(() => st().setInspectorNode("a"));
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    fireEvent.click(screen.getByTitle("Go to “Grammar”"));
    expect(st().selectedNodeIds).toEqual(["b"]);
    expect(st().inspectorNodeId).toBe("a");
  });

  it("× removes that link, with Undo", () => {
    content();
    act(() => st().setInspectorNode("a"));
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove the connection to “Grammar”" }));
    expect(st().edges.some((e) => e.id === "e_a_b")).toBe(false);
    expect(screen.getByText("Connected to (1)")).toBeTruthy();
    const [, opts] = toastMock.mock.calls[0];
    act(() => opts.action.onClick());
    expect(st().edges.some((e) => e.id === "e_a_b")).toBe(true);
    expect(st().inspectorNodeId).toBe("a");
    expect(screen.getByText("Connected to (2)")).toBeTruthy();
  });

  it("undo keeps the panel open on an idea that's still there, and closes it when the idea goes", () => {
    content();
    st().addChildNode("a");
    const child = st().selectedNodeId!;
    act(() => st().setInspectorNode(child));
    st().undo();
    expect(st().inspectorNodeId).toBeNull();
  });

  it("view-only visitors can follow links but not remove them", () => {
    load([node("a"), node("b")], [link("a", "b")], true);
    act(() => st().setInspectorNode("a"));
    render(<NodeInspectorPanel endpoint="/api/shared/t" />);
    expect(screen.queryByRole("button", { name: /Remove the connection/ })).toBeNull();
    fireEvent.click(screen.getByTitle("Go to “b”"));
    expect(st().selectedNodeIds).toEqual(["b"]);
  });
});

describe("Relationships appendix — Markdown", () => {
  const nodes = [node("e", "စာမေးပွဲ Exams"), node("g", "Grammar"), node("v", "ဝေါဟာရ *Vocabulary*"), node("p", "Past papers")];
  const tree = [branch("e", "g"), branch("e", "v")];

  it("isn't added when the map has no links (output unchanged)", () => {
    expect(exportToMarkdown({ nodes, edges: tree })).toBe(
      "- စာမေးပွဲ Exams\n  - Grammar\n  - ဝေါဟာရ \\*Vocabulary\\*\n- Past papers",
    );
  });

  it("writes one line per link: → for an arrow (start-only turned round), ↔ both, — none, label in quotes", () => {
    const edges = [
      ...tree,
      link("g", "v", { endMarker: "arrow", label: "ပြီးရင် then" }),
      link("p", "e", { startMarker: "arrow" }),
      link("v", "p", { startMarker: "arrow", endMarker: "arrow" }),
      link("g", "p"),
    ];
    expect(exportToMarkdown({ nodes, edges }).split("\n").slice(4)).toEqual([
      "",
      "## Relationships",
      "",
      "- Grammar → ဝေါဟာရ \\*Vocabulary\\* (“ပြီးရင် then”)",
      "- စာမေးပွဲ Exams → Past papers",
      "- ဝေါဟာရ \\*Vocabulary\\* ↔ Past papers",
      "- Grammar — Past papers",
    ]);
  });

  it("skips links to missing ideas and names untitled ones; multi-line labels become one line", () => {
    const rels = listRelationships({
      nodes: [node("a", "Two\nlines"), node("b", "")],
      edges: [link("a", "b", { label: "x\ny" }), link("a", "gone")],
    });
    expect(rels).toEqual([{ from: "Two lines", to: "Untitled", mark: "—", label: "x y" }]);
  });

  it("round trip: re-importing an export gives the same ideas and the links back (labels unescaped)", () => {
    const edges = [
      ...tree,
      link("g", "v", { endMarker: "arrow", label: "a *b*" }),
      link("p", "e", { startMarker: "arrow", endMarker: "arrow" }),
      link("g", "p"),
    ];
    const back = importFromMarkdown(exportToMarkdown({ nodes, edges }));
    const label = (id: string) => back.nodes.find((n) => n.id === id)?.data.label;
    // Ideas' text comes back as written, unescaped (2b-15; it used to keep the \\*).
    expect(back.nodes.map((n) => n.data.label).sort()).toEqual(
      ["Grammar", "Past papers", "စာမေးပွဲ Exams", "ဝေါဟာရ *Vocabulary*"].sort(),
    );
    const links = back.edges
      .filter((e) => e.data?.kind === "link")
      .map((e) => [label(e.source), label(e.target), e.data?.startMarker, e.data?.endMarker, e.data?.label]);
    expect(links).toEqual([
      ["Grammar", "ဝေါဟာရ *Vocabulary*", undefined, "arrow", "a *b*"],
      ["Past papers", "စာမေးပွဲ Exams", "arrow", "arrow", undefined],
      ["Grammar", "Past papers", undefined, undefined, undefined],
    ]);
    expect(back.edges.filter((e) => e.data?.kind !== "link")).toHaveLength(2);
  });

  it("a name two ideas share, or a pair already joined by a branch, is left out on import", () => {
    // "C → B": either B would be a new link, so only the shared name keeps it out.
    const md = "- A\n  - B\n  - D\n- B\n- C\n\n## Relationships\n\n- A → B\n- C → B\n- A → D\n- A → C\n- C — A\n- A — A";
    const back = importFromMarkdown(md);
    const label = (id: string) => back.nodes.find((n) => n.id === id)?.data.label;
    const links = back.edges.filter((e) => e.data?.kind === "link").map((e) => `${label(e.source)}-${label(e.target)}`);
    expect(links).toEqual(["A-C"]);
    expect(back.nodes).toHaveLength(5);
  });

  it("someone's own notes under a Relationships heading stay part of the outline", () => {
    const md = "- Family\n\n## Relationships\n\n- Mum and Dad\n- Cousins";
    expect(splitRelationships(md).relationships).toEqual([]);
    // The heading is kept too now, with its lines under it (headings are levels — 2b-15).
    expect(importFromMarkdown(md).nodes.map((n) => n.data.label)).toEqual(["Family", "Relationships", "Mum and Dad", "Cousins"]);
  });

  it("pasting an export leaves the relationship lines out and counts them as skipped", () => {
    const md = exportToMarkdown({ nodes, edges: [...tree, link("g", "p"), link("e", "p")] });
    const route = routeForeignPaste({ files: [], text: md, html: "" });
    expect(route?.kind).toBe("ideas");
    if (route?.kind !== "ideas") return;
    expect(route.items.map((i) => i.label)).toEqual(["စာမေးပွဲ Exams", "Grammar", "ဝေါဟာရ *Vocabulary*", "Past papers"]);
    expect(route.skipped).toBe(2);
  });
});
