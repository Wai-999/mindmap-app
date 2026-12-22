import { describe, it, expect } from "vitest";

import { findStructureProblems, normalizeForest, structureProblemCount } from "@/lib/mindmap/normalize-forest";
import { walkForestPreOrder } from "@/lib/mindmap/walk-tree";
import { getParentId, getRootNodes, isHierarchyEdge } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const node = (id: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } });
const branch = (source: string, target: string, id = `e_${source}_${target}`): MindmapEdge => ({
  id,
  type: "mindmapEdge",
  source,
  target,
});
const link = (source: string, target: string): MindmapEdge => ({ ...branch(source, target), data: { kind: "link" } });
const nodes = (...ids: string[]) => ids.map(node);
const clean = { missingEnds: 0, selfLoops: 0, duplicates: 0, extraParents: 0, loops: 0 };

describe("normalizeForest (2b-15)", () => {
  it("an idea listed twice keeps its first place when choosing where a loop opens", () => {
    // c comes first; a second copy of c later must not move it behind b.
    const result = normalizeForest(nodes("c", "b", "c"), [branch("b", "c"), branch("c", "b")]);
    expect(result.edges).toEqual([link("b", "c"), branch("c", "b")]);
  });

  it("leaves a healthy map exactly as it is", () => {
    const n = nodes("r", "a", "b", "s");
    const edges = [branch("r", "a"), branch("a", "b"), link("b", "r"), link("s", "a")];
    const result = normalizeForest(n, edges);
    expect(result.report).toEqual(clean);
    expect(result.edges).toEqual(edges);
    expect(structureProblemCount(result.report)).toBe(0);
  });

  it("removes lines to or from an idea that isn't there", () => {
    const result = normalizeForest(nodes("r", "a"), [branch("r", "a"), branch("r", "gone"), link("gone", "a"), branch("x", "y")]);
    expect(result.edges.map((e) => e.id)).toEqual(["e_r_a"]);
    expect(result.report).toEqual({ ...clean, missingEnds: 3 });
  });

  it("removes a line from an idea to itself, branch or link", () => {
    const result = normalizeForest(nodes("r", "a"), [branch("r", "a"), branch("a", "a"), link("r", "r")]);
    expect(result.edges.map((e) => e.id)).toEqual(["e_r_a"]);
    expect(result.report).toEqual({ ...clean, selfLoops: 2 });
  });

  it("removes a second line with an id already used — the first one stays", () => {
    // A link and a branch between the same two ideas get the same id (e_r_a).
    const result = normalizeForest(nodes("r", "a"), [branch("r", "a"), link("r", "a")]);
    expect(result.edges).toEqual([branch("r", "a")]);
    expect(result.report).toEqual({ ...clean, duplicates: 1 });
  });

  it("an idea with two parents keeps the first; the second parent's line becomes a link", () => {
    const result = normalizeForest(nodes("p1", "p2", "c"), [branch("p1", "c"), branch("p2", "c")]);
    expect(result.edges).toEqual([branch("p1", "c"), link("p2", "c")]);
    expect(result.report).toEqual({ ...clean, extraParents: 1 });
    expect(getParentId(result.edges, "c")).toBe("p1");
  });

  it("…but just goes when those two ideas are already joined", () => {
    const n = nodes("p1", "p2", "c");
    const viaLink = normalizeForest(n, [link("c", "p2"), branch("p1", "c"), branch("p2", "c", "other-id")]);
    expect(viaLink.edges).toEqual([link("c", "p2"), branch("p1", "c")]);
    expect(viaLink.report.extraParents).toBe(1);
    // The same parent twice under different ids: one line is enough.
    const twice = normalizeForest(n, [branch("p1", "c"), branch("p1", "c", "again")]);
    expect(twice.edges).toEqual([branch("p1", "c")]);
    expect(twice.report.extraParents).toBe(1);
  });

  it("keeps the converted line's own look (label, colour, dashes), as a link", () => {
    const look = { label: "also", colorOverride: "#ff0000", line: "dashed" as const };
    const styled: MindmapEdge = { ...branch("p2", "c"), data: look };
    const result = normalizeForest(nodes("p1", "p2", "c"), [branch("p1", "c"), styled]);
    expect(result.edges[1]).toEqual({ ...styled, data: { ...look, kind: "link" } });
  });

  it("opens a loop at the idea that comes first in the map, which becomes a main idea", () => {
    // b → c → d → b, a ring with no way in from a main idea.
    const n = nodes("r", "c", "b", "d");
    const result = normalizeForest(n, [branch("b", "c"), branch("c", "d"), branch("d", "b")]);
    expect(result.report).toEqual({ ...clean, loops: 1 });
    // "c" is first in the map's order: its parent line (b → c) becomes a link.
    expect(result.edges).toEqual([link("b", "c"), branch("c", "d"), branch("d", "b")]);
    expect(getRootNodes(n, result.edges).map((x) => x.id)).toEqual(["r", "c"]);
  });

  it("opens every separate loop, a two-idea loop too", () => {
    const n = nodes("a", "b", "x", "y", "z");
    const result = normalizeForest(n, [branch("a", "b"), branch("b", "a"), branch("x", "y"), branch("y", "z"), branch("z", "x")]);
    expect(result.report.loops).toBe(2);
    expect(result.edges.filter((e) => !isHierarchyEdge(e)).map((e) => e.target)).toEqual(["a", "x"]);
  });

  it("a branch hanging off a loop comes along with the opened loop", () => {
    const n = nodes("a", "b", "leaf");
    const result = normalizeForest(n, [branch("a", "b"), branch("b", "a"), branch("b", "leaf")]);
    expect(result.report.loops).toBe(1);
    const order: string[] = [];
    walkForestPreOrder(n, result.edges, (x, depth) => order.push(`${depth}:${x.id}`));
    expect(order).toEqual(["0:a", "1:b", "2:leaf"]);
  });

  it("a second parent inside the idea's own branch: fixed without a loop left over", () => {
    // r → b, b → c, and c → b too (b's second parent is its own child).
    const n = nodes("r", "b", "c");
    const result = normalizeForest(n, [branch("r", "b"), branch("b", "c"), branch("c", "b")]);
    expect(result.report).toEqual({ ...clean, extraParents: 1 });
    // b and c are already joined by their branch line, so the extra one just goes.
    expect(result.edges).toEqual([branch("r", "b"), branch("b", "c")]);
  });

  it("never touches the ideas, and repairing twice changes nothing more", () => {
    const n = nodes("a", "b", "c", "d");
    const edges = [branch("a", "b"), branch("b", "a"), branch("c", "b"), branch("a", "a"), branch("a", "zz"), branch("c", "d"), link("c", "d")];
    const before = JSON.stringify(n);
    const once = normalizeForest(n, edges);
    expect(JSON.stringify(n)).toBe(before);
    expect(structureProblemCount(once.report)).toBeGreaterThan(0);
    const twice = normalizeForest(n, once.edges);
    expect(twice.report).toEqual(clean);
    expect(twice.edges).toEqual(once.edges);
  });

  it("findStructureProblems reports without changing anything", () => {
    const edges = [branch("a", "b"), branch("b", "a")];
    const copy = JSON.parse(JSON.stringify(edges));
    expect(findStructureProblems(nodes("a", "b"), edges)).toEqual({ ...clean, loops: 1 });
    expect(edges).toEqual(copy);
  });

  it("counts every kind of problem in the total", () => {
    expect(structureProblemCount({ missingEnds: 1, selfLoops: 2, duplicates: 3, extraParents: 4, loops: 5 })).toBe(15);
  });

  it("an idea listed twice is still one idea", () => {
    const result = normalizeForest([node("a"), node("b"), node("a")], [branch("a", "b")]);
    expect(result.report).toEqual(clean);
  });
});
