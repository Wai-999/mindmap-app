import { describe, it, expect, beforeEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import { mindmapContentSchema, storedContentSchema } from "@/lib/validations/mindmap";
import { decodeContent, encodeContent } from "@/lib/mindmap/content-codec";
import {
  arrowEnds,
  arrowPatch,
  clampEdgeLabel,
  clipEdgeLabel,
  edgeColor,
  LINK_DASH,
  LINK_STROKE,
  resolveEdgeLook,
  type ArrowEnds,
} from "@/lib/mindmap/edge-style";
import { buildClipboard, instantiate, parseClipboard, serializeClipboard } from "@/lib/mindmap/clipboard";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x = 0, y = 0): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, data: { label } };
}
const s = () => useEditorStore.getState();
const link = () => s().edges.find((e) => e.id === "e_a_x")!;

// r ─ a   x      a ┄┄ x is a link (Burmese + English labels)
const NODES = [node("r", "စာမေးပွဲ Exams"), node("a", "Grammar", 260, 0), node("x", "ပြန်လှန်လေ့ကျင့် Revision", 0, 300)];
const EDGES: MindmapEdge[] = [
  { id: "e_r_a", type: "mindmapEdge", source: "r", target: "a" },
  { id: "e_a_x", type: "mindmapEdge", source: "a", target: "x", data: { kind: "link" } },
];

const STYLED: MindmapEdge = {
  id: "e_a_x",
  type: "mindmapEdge",
  source: "a",
  target: "x",
  data: { kind: "link", label: "ပြီးရင် then", startMarker: "arrow", endMarker: "arrow", line: "solid", colorOverride: "#ec4899" },
};

describe("link look: stored fields", () => {
  it("accepts a label, arrowheads, solid/dashed and a colour, and round-trips them", () => {
    const content = { nodes: NODES, edges: [EDGES[0], STYLED] };
    expect(mindmapContentSchema.safeParse(content).success).toBe(true);
    expect(decodeContent(encodeContent(content)).edges[1].data).toEqual(STYLED.data);
  });

  it("caps a label at 200 characters", () => {
    const at = (label: string) => ({ nodes: NODES, edges: [{ ...STYLED, data: { kind: "link" as const, label } }] });
    expect(mindmapContentSchema.safeParse(at("က".repeat(200))).success).toBe(true);
    expect(mindmapContentSchema.safeParse(at("က".repeat(201))).success).toBe(false);
  });

  it("keeps a look from a newer build instead of refusing the map", () => {
    const newer = { nodes: NODES, edges: [{ ...STYLED, data: { kind: "link", line: "dotted", endMarker: "diamond", glow: true } }] };
    // The strict schema (what this build writes) doesn't know them…
    expect(mindmapContentSchema.safeParse(newer).success).toBe(false);
    // …but reading and re-saving keeps them, so nothing is lost.
    const read = storedContentSchema.parse(newer);
    expect(read.edges[0].data).toEqual({ kind: "link", line: "dotted", endMarker: "diamond", glow: true });
    // And they draw as today's link.
    expect(resolveEdgeLook(read.edges[0].data, { branchColor: "#000" })).toMatchObject({ dash: LINK_DASH, end: false });
  });
});

describe("resolveEdgeLook", () => {
  it("draws an unstyled link exactly as before: grey, dashed, no arrowheads", () => {
    expect(resolveEdgeLook({ kind: "link" }, { branchColor: "#6366f1" })).toEqual({
      stroke: LINK_STROKE,
      strokeWidth: 2,
      dash: LINK_DASH,
      start: false,
      end: false,
      halo: false,
    });
    // Selected: the accent colour, a little thicker, with the soft band.
    expect(resolveEdgeLook({ kind: "link" }, { branchColor: "#6366f1", selected: true })).toMatchObject({
      stroke: "var(--primary)",
      strokeWidth: 2.5,
      halo: true,
    });
  });

  it("draws a branch line as before: its branch colour, solid", () => {
    expect(resolveEdgeLook(undefined, { branchColor: "#10b981" })).toEqual({
      stroke: "#10b981",
      strokeWidth: 2.5,
      dash: undefined,
      start: false,
      end: false,
      halo: false,
    });
  });

  it("uses the link's own colour, line and arrowheads — and keeps the colour when selected", () => {
    const look = resolveEdgeLook(STYLED.data, { branchColor: "#000", selected: true });
    expect(look).toEqual({ stroke: "#ec4899", strokeWidth: 2.5, dash: undefined, start: true, end: true, halo: true });
    expect(resolveEdgeLook({ kind: "link", endMarker: "arrow" }, { branchColor: "#000" })).toMatchObject({ start: false, end: true });
  });

  it("ignores a colour it can't safely draw", () => {
    expect(edgeColor("#EC4899")).toBe("#EC4899");
    expect(edgeColor("#abc")).toBe("#abc");
    expect(edgeColor("red; x: url(y)")).toBeUndefined();
    expect(edgeColor("var(--x)")).toBeUndefined();
    expect(resolveEdgeLook({ kind: "link", colorOverride: "url(#x)" }, { branchColor: "#000" }).stroke).toBe(LINK_STROKE);
  });
});

describe("arrow choices", () => {
  it("maps each menu choice to the two marker fields and back", () => {
    for (const ends of ["none", "end", "start", "both"] as ArrowEnds[]) {
      expect(arrowEnds({ kind: "link", ...arrowPatch(ends) })).toBe(ends);
    }
    expect(arrowPatch("none")).toEqual({ startMarker: undefined, endMarker: undefined });
    expect(arrowPatch("end")).toEqual({ startMarker: undefined, endMarker: "arrow" });
  });
});

describe("label text", () => {
  it("is one trimmed line of at most 200 units, never half an emoji", () => {
    expect(clampEdgeLabel("  ပြီးရင်\nthen\t ")).toBe("ပြီးရင် then");
    expect(clampEdgeLabel("a".repeat(250))).toHaveLength(200);
    const emojiAtEdge = "a".repeat(199) + "😀";
    expect(clampEdgeLabel(emojiAtEdge)).toBe("a".repeat(199));
    // While typing, spaces stay (so a space between words can be typed).
    expect(clipEdgeLabel("then ")).toBe("then ");
    expect(clipEdgeLabel(emojiAtEdge)).toBe("a".repeat(199));
  });
});

describe("store: updateLinkEdge", () => {
  beforeEach(() => {
    s().loadMindmap({ id: "m1", title: "Links", nodes: NODES, edges: EDGES, updatedAt: new Date().toISOString() });
    useHistoryStore.getState().reset();
  });

  it("sets the label (tidied) as one undo step", () => {
    const before = useHistoryStore.getState().past.length;
    expect(s().updateLinkEdge("e_a_x", { label: "  ပြီးရင် then \n" })).toBe(true);
    expect(link().data).toEqual({ kind: "link", label: "ပြီးရင် then" });
    expect(s().dirty).toBe(true);
    expect(useHistoryStore.getState().past.length).toBe(before + 1);
    s().undo();
    expect(link().data).toEqual({ kind: "link" });
  });

  it("changes colour, arrows and line together in one step", () => {
    const before = useHistoryStore.getState().past.length;
    s().updateLinkEdge("e_a_x", { colorOverride: "#ec4899", line: "solid", ...arrowPatch("both") });
    expect(link().data).toEqual({ kind: "link", colorOverride: "#ec4899", line: "solid", startMarker: "arrow", endMarker: "arrow" });
    expect(useHistoryStore.getState().past.length).toBe(before + 1);
  });

  it("clears a field set to undefined or an empty label, back to the default", () => {
    s().updateLinkEdge("e_a_x", { label: "then", colorOverride: "#ec4899", line: "solid", endMarker: "arrow" });
    s().updateLinkEdge("e_a_x", { label: "   ", colorOverride: undefined, line: undefined, ...arrowPatch("none") });
    expect(link().data).toEqual({ kind: "link" });
  });

  it("adds no undo step when nothing changes", () => {
    s().updateLinkEdge("e_a_x", { label: "then" });
    const before = useHistoryStore.getState().past.length;
    const revision = s().revision;
    expect(s().updateLinkEdge("e_a_x", { label: " then " })).toBe(false);
    expect(s().updateLinkEdge("e_a_x", {})).toBe(false);
    expect(useHistoryStore.getState().past.length).toBe(before);
    expect(s().revision).toBe(revision);
  });

  it("never touches what a link joins, a branch line, a missing edge, or a view-only map", () => {
    s().updateLinkEdge("e_a_x", { label: "then", ...({ source: "r", kind: "hierarchy" } as object) });
    expect(link()).toMatchObject({ source: "a", target: "x", data: { kind: "link", label: "then" } });
    expect(s().updateLinkEdge("e_r_a", { label: "no" })).toBe(false);
    expect(s().edges.find((e) => e.id === "e_r_a")!.data).toBeUndefined();
    expect(s().updateLinkEdge("nope", { label: "no" })).toBe(false);
    useEditorStore.setState({ readOnly: true });
    expect(s().updateLinkEdge("e_a_x", { label: "changed" })).toBe(false);
    expect(link().data?.label).toBe("then");
  });

  it("keeps the look when a link's end is dragged to another idea", () => {
    s().updateLinkEdge("e_a_x", { label: "then", endMarker: "arrow" });
    s().reconnectLinkEdge("e_a_x", "r", "x");
    const moved = s().edges.find((e) => e.source === "r" && e.target === "x")!;
    expect(moved.data).toEqual({ kind: "link", label: "then", endMarker: "arrow" });
  });
});

describe("copy and paste", () => {
  it("keeps a link's label, arrows, line and colour", () => {
    const payload = buildClipboard(NODES, [EDGES[0], STYLED], [], ["r", "a", "x"], "m1")!;
    const parsed = parseClipboard(serializeClipboard(payload).json)!;
    const pasted = instantiate(parsed).edges.find((e) => e.data?.kind === "link")!;
    expect(pasted.data).toEqual(STYLED.data);
  });
});
