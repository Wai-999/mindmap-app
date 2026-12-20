import { describe, it, expect } from "vitest";

import { nodeDataSchema, storedContentSchema, updateMindmapSchema } from "@/lib/validations/mindmap";
import {
  CONTENT_FORMAT_VERSION,
  decodeContent,
  decodeErrorMessage,
  encodeContent,
  MindmapContentDecodeError,
  MindmapContentTooNewError,
} from "@/lib/mindmap/content-codec";
import { canonicalContent } from "@/lib/mindmap/canonical-content";
import { SHAPE_META, toKnownShape } from "@/lib/mindmap/shapes";
import type { MindmapContent } from "@/types/mindmap";

// A map as a NEWER build might save it: a shape this build doesn't know, plus
// node/edge data fields it has never heard of.
const fromNewerBuild = {
  nodes: [
    {
      id: "a",
      type: "mindmapNode",
      position: { x: 0, y: 0 },
      selected: true, // React Flow runtime field: still stripped
      data: { label: "Star", shape: "star", glow: { radius: 4 } },
    },
    { id: "b", type: "mindmapNode", position: { x: 200, y: 0 }, data: { label: "Plain" } },
  ],
  edges: [{ id: "e", type: "mindmapEdge", source: "a", target: "b", data: { kind: "link", dash: "dotted" } }],
} as unknown as MindmapContent;

describe("ellipse shape (W1.13)", () => {
  it("is a real shape in the strict schema", () => {
    expect(nodeDataSchema.safeParse({ label: "Circle", shape: "ellipse" }).success).toBe(true);
  });

  it("is in the shape grid as Circle, and chevron reads as Block arrow", () => {
    expect(SHAPE_META.map((m) => m.value)).toEqual([
      "rounded",
      "ellipse",
      "rectangle",
      "triangle",
      "pentagon",
      "diamond",
      "pill",
      "parallelogram",
      "chevron",
    ]);
    expect(SHAPE_META.find((m) => m.value === "ellipse")!.label).toBe("Circle");
    expect(SHAPE_META.find((m) => m.value === "chevron")!.label).toBe("Block arrow");
  });

  it("every strict-schema shape has a grid tile (nothing unreachable)", () => {
    const tiles = new Set(SHAPE_META.map((m) => m.value));
    for (const shape of nodeDataSchema.shape.shape.unwrap().options) expect(tiles.has(shape)).toBe(true);
  });
});

describe("forward-compatible reading and saving (W1.13)", () => {
  it("keeps an unknown shape and unknown data fields; still drops React Flow runtime fields", () => {
    const parsed = storedContentSchema.parse(fromNewerBuild);
    const a = parsed.nodes[0] as unknown as Record<string, unknown> & { data: Record<string, unknown> };
    expect(a.data.shape).toBe("star");
    expect(a.data.glow).toEqual({ radius: 4 });
    expect(a.selected).toBeUndefined();
    expect((parsed.edges[0].data as Record<string, unknown>).dash).toBe("dotted");
  });

  it("still enforces the caps and types of the fields it knows", () => {
    const longShape = { nodes: [{ ...fromNewerBuild.nodes[1], data: { label: "x", shape: "s".repeat(31) } }], edges: [] };
    expect(storedContentSchema.safeParse(longShape).success).toBe(false);
    const badLabel = { nodes: [{ ...fromNewerBuild.nodes[1], data: { label: 5 } }], edges: [] };
    expect(storedContentSchema.safeParse(badLabel).success).toBe(false);
    const badSticky = { nodes: [{ ...fromNewerBuild.nodes[1], data: { label: "x", sticky: "yes" } }], edges: [] };
    expect(storedContentSchema.safeParse(badSticky).success).toBe(false);
  });

  it("an autosave body keeps them (the PATCH schema is the stored one)", () => {
    const body = updateMindmapSchema.parse({ content: fromNewerBuild, clientUpdatedAt: "x" });
    expect(body.content!.nodes[0].data.shape).toBe("star");
    expect((body.content!.nodes[0].data as Record<string, unknown>).glow).toEqual({ radius: 4 });
  });

  it("they survive a full load → save → load round trip", () => {
    const loaded = decodeContent(JSON.stringify({ version: 1, content: fromNewerBuild }));
    const saved = updateMindmapSchema.parse({ content: loaded }).content!;
    const reloaded = decodeContent(encodeContent(saved));
    expect(reloaded.nodes[0].data.shape).toBe("star");
    expect((reloaded.nodes[0].data as Record<string, unknown>).glow).toEqual({ radius: 4 });
    expect((reloaded.edges[0].data as Record<string, unknown>).dash).toBe("dotted");
  });

  it("an unknown shape draws as rounded", () => {
    expect(toKnownShape("star")).toBe("rounded");
    expect(toKnownShape(undefined)).toBe("rounded");
    expect(toKnownShape("ellipse")).toBe("ellipse");
  });

  it("the self-save check sees extra fields (a newer field change is a real difference)", () => {
    const changed = structuredClone(fromNewerBuild) as unknown as { nodes: { data: { glow: { radius: number } } }[] };
    changed.nodes[0].data.glow.radius = 9;
    expect(canonicalContent(fromNewerBuild)).not.toBe(canonicalContent(changed));
  });
});

describe("a map saved by a newer envelope version (W1.13)", () => {
  const tooNew = JSON.stringify({ version: CONTENT_FORMAT_VERSION + 1, content: { anything: true } });

  it("fails closed with its own error, still a decode error for every existing caller", () => {
    let err: unknown;
    try {
      decodeContent(tooNew);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(MindmapContentTooNewError);
    expect(err).toBeInstanceOf(MindmapContentDecodeError);
    expect((err as MindmapContentTooNewError).version).toBe(CONTENT_FORMAT_VERSION + 1);
  });

  it("tells the user to update, where other unreadable content gets the generic message", () => {
    expect(() => decodeContent(tooNew)).toThrow(/newer version of Mindmap/);
    let generic: MindmapContentDecodeError | undefined;
    try {
      decodeContent("not json");
    } catch (e) {
      generic = e as MindmapContentDecodeError;
    }
    expect(decodeErrorMessage(generic!)).toBe("This mindmap's saved content could not be read");
    try {
      decodeContent(tooNew);
    } catch (e) {
      expect(decodeErrorMessage(e as MindmapContentDecodeError)).toMatch(/Update the app/);
    }
  });

  it("the current version still reads normally", () => {
    const ok = JSON.stringify({ version: CONTENT_FORMAT_VERSION, content: { nodes: [], edges: [] } });
    expect(decodeContent(ok)).toEqual({ nodes: [], edges: [] });
  });
});
