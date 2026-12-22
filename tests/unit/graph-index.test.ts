import { describe, it, expect } from "vitest";

import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";
import { attachmentsByNode, descendantCount, hierarchyIndex, nodeById } from "@/lib/mindmap/graph-index";
import {
  collapsedIds,
  getChildIds,
  getDescendantIds,
  getHiddenIds,
  getHiddenIdsUnder,
  getParentId,
  getRootNode,
  getRootNodes,
  getSubtreeIds,
  isHierarchyEdge,
} from "@/lib/mindmap/tree-utils";
import { generateMap } from "../bench/generate-map";

// 2b-19: the shared index and the linear tree walks give exactly the answers the old
// linear searches gave — same ids, same order — on tidy maps and on broken ones.

const node = (id: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x: 0, y: 0 },
  data: { label: id, ...data },
});
const branch = (source: string, target: string, id = `${source}-${target}`): MindmapEdge => ({ id, type: "mindmapEdge", source, target });
const link = (source: string, target: string): MindmapEdge => ({ ...branch(source, target, `l${source}-${target}`), data: { kind: "link" } });
const file = (id: string, nodeId: string, mimeType: string): AttachmentRecord => ({ id, nodeId, name: id, url: `/u/${id}`, size: id.length, mimeType });

// ── the code this slice replaced, kept as the reference ──────────────────────────
const oldChildIds = (edges: MindmapEdge[], id: string) =>
  edges.filter((e) => isHierarchyEdge(e) && e.source === id).map((e) => e.target);
function oldDescendantIds(edges: MindmapEdge[], nodeId: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>([nodeId]);
  const stack = oldChildIds(edges, nodeId);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    stack.push(...oldChildIds(edges, id));
  }
  return result;
}
function oldHiddenIds(nodes: MindmapNode[], edges: MindmapEdge[]): string[] {
  const hidden = new Set<string>();
  for (const n of nodes) if (n.data.collapsed) for (const id of oldDescendantIds(edges, n.id)) hidden.add(id);
  return [...hidden];
}
const hasOldParent = (edges: MindmapEdge[], id: string) => edges.some((e) => isHierarchyEdge(e) && e.target === id);

// A broken map: lines anywhere — loops, repeats, to itself, to ids that don't exist —
// repeated idea ids, folds and files at random. Seeded, so a failure repeats.
function messyMap(seed: number) {
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const ids = Array.from({ length: 4 + Math.floor(rand() * 20) }, (_, i) => `n${i}`);
  const nodes = ids.map((id) => node(id, rand() < 0.3 ? { collapsed: true } : {}));
  if (rand() < 0.5) nodes.push(node(pick(ids), { label: "repeat", collapsed: rand() < 0.5 }));
  const edges: MindmapEdge[] = [];
  const lines = Math.floor(rand() * ids.length * 2);
  for (let k = 0; k < lines; k++) {
    const source = rand() < 0.05 ? "ghost" : pick(ids);
    const target = rand() < 0.05 ? "ghost" : pick(ids);
    edges.push(rand() < 0.2 ? link(source, target) : branch(source, target, `e${k}`));
  }
  const attachments = Array.from({ length: Math.floor(rand() * 8) }, (_, k) =>
    file(`f${k}`, pick(ids), pick(["image/png", "application/pdf", "image/jpeg", "text/plain"])),
  );
  return { ids: [...ids, "ghost", "nobody"], nodes, edges, attachments };
}

describe("tree walks: the same answers as before, in the same order", () => {
  it("on 300 broken maps", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { ids, nodes, edges } = messyMap(seed);
      for (const id of ids) {
        expect(getDescendantIds(edges, id)).toEqual(oldDescendantIds(edges, id));
        expect(getSubtreeIds(edges, id)).toEqual([id, ...oldDescendantIds(edges, id)]);
      }
      expect([...getHiddenIds(nodes, edges)]).toEqual(oldHiddenIds(nodes, edges));
      expect(getRootNodes(nodes, edges)).toEqual(nodes.filter((n) => !hasOldParent(edges, n.id)));
      expect(getRootNode(nodes, edges)).toBe(nodes.find((n) => !hasOldParent(edges, n.id)) ?? null);
    }
  });

  it("on a generated 1000-idea map", () => {
    const { nodes, edges } = generateMap(1000);
    expect([...getHiddenIds(nodes, edges)]).toEqual(oldHiddenIds(nodes, edges));
    expect(getHiddenIds(nodes, edges).size).toBeGreaterThan(0);
    for (const n of nodes.slice(0, 50)) expect(getDescendantIds(edges, n.id)).toEqual(oldDescendantIds(edges, n.id));
  });

  it("a loop finishes; a long branch doesn't overflow the stack", () => {
    expect(getDescendantIds([branch("a", "b"), branch("b", "a")], "a")).toEqual(["b"]);
    const chain = Array.from({ length: 150_000 }, (_, i) => branch(`c${i}`, `c${i + 1}`));
    expect(getDescendantIds(chain, "c0")).toHaveLength(150_000);
    const wide = Array.from({ length: 150_000 }, (_, i) => branch("hub", `w${i}`));
    expect(getDescendantIds(wide, "hub")).toHaveLength(150_000);
  });

  it("collapsedIds lists the folded ideas in map order; nothing folded hides nothing", () => {
    const nodes = [node("a", { collapsed: true }), node("b"), node("c", { collapsed: true })];
    expect(collapsedIds(nodes)).toEqual(["a", "c"]);
    expect(getHiddenIdsUnder([], [branch("a", "b")]).size).toBe(0);
    expect([...getHiddenIdsUnder(["a"], [branch("a", "b"), branch("b", "c"), link("a", "x")])]).toEqual(["b", "c"]);
  });
});

describe("graph index: the same answers as the linear searches", () => {
  it("on 300 broken maps", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { ids, nodes, edges, attachments } = messyMap(seed);
      const byId = nodeById(nodes);
      const tree = hierarchyIndex(edges);
      const files = attachmentsByNode(attachments);
      for (const id of ids) {
        expect(byId.get(id)).toBe(nodes.find((n) => n.id === id));
        expect(tree.parentOf.get(id) ?? null).toBe(getParentId(edges, id));
        expect([...(tree.childrenOf.get(id) ?? [])]).toEqual(getChildIds(edges, id));
        expect(descendantCount(tree, id)).toBe(oldDescendantIds(edges, id).length);
        expect(files.first.get(id)).toBe(attachments.find((a) => a.nodeId === id));
        expect(files.firstImage.get(id)).toBe(attachments.find((a) => a.nodeId === id && a.mimeType.startsWith("image/")));
      }
    }
  });

  it("a repeated id keeps the first idea; two parents keep the first line; repeats count", () => {
    const first = node("x", { label: "first" });
    expect(nodeById([first, node("x", { label: "second" })]).get("x")).toBe(first);
    const tree = hierarchyIndex([branch("p1", "c"), branch("p2", "c"), branch("p1", "c", "again"), link("q", "c")]);
    expect(tree.parentOf.get("c")).toBe("p1");
    expect(tree.childrenOf.get("p1")).toEqual(["c", "c"]);
    expect(tree.childrenOf.has("q")).toBe(false); // a link isn't a branch
  });

  it("first file vs first picture", () => {
    const pdf = file("doc", "a", "application/pdf");
    const png = file("pic", "a", "image/png");
    const index = attachmentsByNode([pdf, png, file("pic2", "a", "image/jpeg")]);
    expect(index.first.get("a")).toBe(pdf);
    expect(index.firstImage.get("a")).toBe(png);
    expect(index.first.get("b")).toBeUndefined();
  });

  it("built once per array, and a new array (the store's next state) gets a fresh one", () => {
    const nodes = [node("a")];
    const edges = [branch("a", "b")];
    const attachments = [file("f", "a", "image/png")];
    expect(nodeById(nodes)).toBe(nodeById(nodes));
    expect(hierarchyIndex(edges)).toBe(hierarchyIndex(edges));
    expect(attachmentsByNode(attachments)).toBe(attachmentsByNode(attachments));

    const renamed = [node("a", { label: "renamed" })];
    expect(nodeById(renamed).get("a")?.data.label).toBe("renamed");
    expect(nodeById(nodes).get("a")?.data.label).toBe("a");
    expect(hierarchyIndex([...edges, branch("a", "c")]).childrenOf.get("a")).toEqual(["b", "c"]);
    expect(attachmentsByNode([]).first.size).toBe(0);
  });
});
