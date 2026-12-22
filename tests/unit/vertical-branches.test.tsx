import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Position, ReactFlowProvider } from "@xyflow/react";

// 3-4 (C11b): a main idea's branch can grow up or down from it, org-chart style
// (data.branch on its direct child), beside its left and right branches.
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
const seen = vi.hoisted(() => ({ flow: [] as Record<string, unknown>[] }));
vi.mock("@xyflow/react", async (importOriginal) => {
  const rf = await importOriginal<typeof import("@xyflow/react")>();
  const { createElement } = await import("react");
  return {
    ...rf,
    ReactFlow: (props: Parameters<typeof rf.ReactFlow>[0]) => {
      seen.flow.push(props as Record<string, unknown>);
      return createElement(rf.ReactFlow, props);
    },
  };
});

import type { ComponentProps } from "react";
import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { MindmapEdge as MindmapEdgeView } from "@/components/editor/edges/mindmap-edge";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";
import { useHistoryStore } from "@/store/history-store";
import {
  edgeMode,
  getBranchSideMap,
  getFanSideMap,
  getPrimaryFanSide,
  getTreeLayoutModes,
  getVerticalBranches,
  nodeRect,
  resolveHierarchyEdgeParams,
} from "@/lib/mindmap/edge-docking";
import {
  countChildrenOnSide,
  pickChildSide,
  regionAround,
  rootRegions,
  settledBranches,
  stackKey,
} from "@/lib/mindmap/branch-side";
import { balancedLeftIds, computeSubtreeLayout, computeTreeLayout, COUSIN_GAP } from "@/lib/mindmap/layout-tree";
import { childFlow, nextChildSlot } from "@/lib/mindmap/structure";
import { getChildIds, getSubtreeIds } from "@/lib/mindmap/tree-utils";
import { getNodeSize } from "@/lib/mindmap/node-size";
import { buildClipboard } from "@/lib/mindmap/clipboard";
import { mindmapContentSchema, storedContentSchema } from "@/lib/validations/mindmap";
import { CONTENT_FORMAT_VERSION } from "@/lib/mindmap/content-codec";
import { exportToJson } from "@/lib/export/to-json";
import { parseJsonImport } from "@/lib/export/from-json";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
    constructor() {}
  } as unknown as typeof DOMMatrixReadOnly;
});

const st = () => useEditorStore.getState();
const card = (id: string, x: number, y: number, data: Partial<MindmapNode["data"]> = {}, width = 120, height = 40): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  measured: { width, height },
  data: { label: id, ...data },
});
const branch = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const at = (id: string) => st().nodes.find((n) => n.id === id)!;
const pos = (id: string) => at(id).position;
const box = (n: MindmapNode) => ({ x: n.position.x, y: n.position.y, w: n.measured!.width!, h: n.measured!.height! });
const history = () => useHistoryStore.getState().past.length;

function load(nodes: MindmapNode[], edges: MindmapEdge[] = [], readOnly = false) {
  st().loadMindmap({ id: "m1", title: "Org", nodes, edges, updatedAt: new Date().toISOString() });
  useHistoryStore.getState().reset();
  useEditorStore.setState({ readOnly, editingNodeId: null });
}

// "ရုံးချုပ် HQ" (160 × 56) with two right branches, one left, two going up (u1 has a
// child) and one going down (d1 has a child).
const ROOT = () => card("root", 0, 0, { label: "ရုံးချုပ် HQ" }, 160, 56);
function orgNodes(): MindmapNode[] {
  return [
    ROOT(),
    card("r1", 260, -45),
    card("r2", 260, 45),
    card("l1", -220, 8),
    card("u1", -60, -180, { branch: "up" }),
    card("u1a", -60, -320),
    card("u2", 100, -180, { branch: "up" }),
    card("d1", 20, 200, { branch: "down" }),
    card("d1a", 20, 330),
  ];
}
const ORG_EDGES = [
  branch("root", "r1"),
  branch("root", "r2"),
  branch("root", "l1"),
  branch("root", "u1"),
  branch("u1", "u1a"),
  branch("root", "u2"),
  branch("root", "d1"),
  branch("d1", "d1a"),
];
const loadOrg = () => load(orgNodes(), ORG_EDGES);

beforeEach(() => loadOrg());
afterEach(() => {
  cleanup();
  seen.flow = [];
});

describe("reading a map", () => {
  it("a main idea's up/down children and everything under them read top-to-bottom; the rest as before", () => {
    const modes = getTreeLayoutModes(orgNodes(), ORG_EDGES);
    expect(Object.fromEntries(modes)).toEqual({
      root: "LR", r1: "LR", r2: "LR", l1: "LR", u1: "TB", u1a: "TB", u2: "TB", d1: "TB", d1a: "TB",
    });
    expect(Object.fromEntries(getVerticalBranches(orgNodes(), ORG_EDGES))).toEqual({
      u1: "up", u1a: "up", u2: "up", d1: "down", d1a: "down",
    });
  });

  it("a main idea with only a branch above still reads left-right (that branch isn't the old top-to-bottom shape)", () => {
    const nodes = [ROOT(), card("u", 20, -140, { branch: "up" })];
    expect(getTreeLayoutModes(nodes, [branch("root", "u")]).get("root")).toBe("LR");
    expect(getVerticalBranches(nodes, [branch("root", "u")]).get("u")).toBe("up");
    // The same map from before 3-4 (no mark) reads top-to-bottom, exactly as it did.
    const legacy = [ROOT(), card("u", 20, -140)];
    expect(getTreeLayoutModes(legacy, [branch("root", "u")]).get("root")).toBe("TB");
    expect(getVerticalBranches(legacy, [branch("root", "u")]).size).toBe(0);
  });

  it("counts only under a main idea reading left-right, and only on its direct children", () => {
    const tb = orgNodes().map((n) => (n.id === "root" ? { ...n, data: { ...n.data, layout: "TB" as const } } : n));
    expect(getVerticalBranches(tb, ORG_EDGES).size).toBe(0);
    expect(new Set(getTreeLayoutModes(tb, ORG_EDGES).values())).toEqual(new Set(["TB"]));
    const radial = orgNodes().map((n) => (n.id === "root" ? { ...n, data: { ...n.data, layout: "radial" as const } } : n));
    expect(getVerticalBranches(radial, ORG_EDGES).size).toBe(0);
    const deep = [...orgNodes(), card("r1x", 500, -45, { branch: "up" })];
    const edges = [...ORG_EDGES, branch("r1", "r1x")];
    expect(getVerticalBranches(deep, edges).has("r1x")).toBe(false);
    expect(getTreeLayoutModes(deep, edges).get("r1x")).toBe("LR");
  });

  it("the main idea's line to a vertical branch leaves from its top or bottom; side lines from its sides", () => {
    const nodes = orgNodes();
    const modes = getTreeLayoutModes(nodes, ORG_EDGES);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const dock = (p: string, c: string) => {
      const params = resolveHierarchyEdgeParams(nodeRect(byId.get(p)!), nodeRect(byId.get(c)!), edgeMode(modes, p, c));
      return [params.sourcePosition, params.targetPosition];
    };
    expect(dock("root", "u2")).toEqual([Position.Top, Position.Bottom]); // u2 reaches past the main idea's right edge
    expect(dock("root", "d1")).toEqual([Position.Bottom, Position.Top]);
    expect(dock("root", "r1")).toEqual([Position.Right, Position.Left]);
    expect(dock("root", "l1")).toEqual([Position.Left, Position.Right]);
    expect(dock("u1", "u1a")).toEqual([Position.Top, Position.Bottom]);
    expect(edgeMode(modes, "root", "nope")).toBe("LR");
    expect(getFanSideMap(nodes, ORG_EDGES).get("root")).toEqual(
      new Set([Position.Right, Position.Left, Position.Top, Position.Bottom]),
    );
    expect(getBranchSideMap(nodes, ORG_EDGES).get("u1")).toEqual(new Set([Position.Bottom, Position.Top]));
    expect(getPrimaryFanSide(nodes, ORG_EDGES, "root")).toBe(Position.Right);
    // Only a branch going up: the fold chevron sits on top.
    const upOnly = [ROOT(), card("u", 20, -140, { branch: "up" })];
    expect(getPrimaryFanSide(upOnly, [branch("root", "u")], "root")).toBe(Position.Top);
  });

  it("a vertical branch out past the main idea's side still docks on top — by its own mode, line and all", () => {
    // "far" sits wholly right of the main idea: by the main idea's own left-right mode
    // its line would leave from the right.
    const nodes = [ROOT(), card("far", 300, -200, { branch: "up" }), card("r1", 260, 0)];
    const edges = [branch("root", "far"), branch("root", "r1")];
    const modes = getTreeLayoutModes(nodes, edges);
    const [root, far] = [nodeRect(nodes[0]), nodeRect(nodes[1])];
    expect(resolveHierarchyEdgeParams(root, far, "LR").sourcePosition).toBe(Position.Right);
    const p = resolveHierarchyEdgeParams(root, far, edgeMode(modes, "root", "far"));
    expect([p.sourcePosition, p.targetPosition]).toEqual([Position.Top, Position.Bottom]);
    expect(getFanSideMap(nodes, edges).get("root")).toEqual(new Set([Position.Top, Position.Right]));
    expect(getBranchSideMap(nodes, edges).get("root")).toEqual(new Set([Position.Top, Position.Right]));

    // The line as drawn: it starts at the middle of the main idea's top edge (80, 0).
    load(nodes, edges);
    const props = {
      id: "e_root_far",
      source: "root",
      target: "far",
      sourceX: 0,
      sourceY: 0,
      targetX: 0,
      targetY: 0,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    } as unknown as ComponentProps<typeof MindmapEdgeView>;
    const view = render(
      <ReactFlowProvider initialNodes={nodes} initialEdges={edges}>
        <svg>
          <MindmapEdgeView {...props} />
        </svg>
      </ReactFlowProvider>,
    );
    const d = view.container.querySelector("path.react-flow__edge-path")!.getAttribute("d")!;
    expect(d.replace(/\s+/g, "")).toMatch(/^M80,0C/);
  });
});

describe("Tidy (left to right)", () => {
  const laidOut = (nodes = orgNodes(), edges = ORG_EDGES, balanced = false) => {
    const positions = computeTreeLayout(nodes, edges, "LR", { balanced });
    return nodes.map((n) => ({ ...n, position: positions[n.id] ?? n.position }));
  };
  const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it("an up branch lies wholly above the main idea, a down branch wholly below", () => {
    const after = laidOut();
    const get = (id: string) => box(after.find((n) => n.id === id)!);
    const root = get("root");
    for (const id of ["u1", "u1a", "u2"]) expect(get(id).y + get(id).h).toBeLessThanOrEqual(root.y);
    for (const id of ["d1", "d1a"]) expect(get(id).y).toBeGreaterThanOrEqual(root.y + root.h);
    expect(get("u1a").y + get("u1a").h).toBeLessThan(get("u1").y); // grows up
    expect(get("d1a").y).toBeGreaterThan(get("d1").y + get("d1").h); // grows down
    expect(after.find((n) => n.id === "root")!.position).toEqual({ x: 0, y: 0 }); // stays put
  });

  it("the side branches land exactly where they would without the vertical ones", () => {
    const sidesOnly = orgNodes().filter((n) => !["u1", "u1a", "u2", "d1", "d1a"].includes(n.id));
    const sideEdges = ORG_EDGES.filter((e) => sidesOnly.some((n) => n.id === e.target));
    const without = computeTreeLayout(sidesOnly, sideEdges, "LR");
    const withThem = computeTreeLayout(orgNodes(), ORG_EDGES, "LR");
    for (const id of ["root", "r1", "r2", "l1"]) expect(withThem[id]).toEqual(without[id]);
  });

  it("one branch sits centred on the main idea; a row going up is lined up on the side facing it", () => {
    const one = laidOut([ROOT(), card("u", 300, -500, { branch: "up" })], [branch("root", "u")]);
    const u = box(one.find((n) => n.id === "u")!);
    expect(u.x + u.w / 2).toBe(80); // the main idea's centre
    const two = laidOut(
      [ROOT(), card("a", 0, -200, { branch: "up" }, 120, 40), card("b", 200, -200, { branch: "up" }, 120, 90)],
      [branch("root", "a"), branch("root", "b")],
    );
    const a = box(two.find((n) => n.id === "a")!);
    const b = box(two.find((n) => n.id === "b")!);
    expect(a.y + a.h).toBe(b.y + b.h);
    expect(b.x).toBeGreaterThanOrEqual(a.x + a.w + 46); // in screen order, a sibling gap apart
  });

  it("a wide row clears tall side stacks instead of covering them", () => {
    const nodes = [ROOT()];
    const edges: MindmapEdge[] = [];
    for (let i = 0; i < 8; i++) {
      nodes.push(card(`r${i}`, 260, i * 90 - 300), card(`l${i}`, -220, i * 90 - 300));
      edges.push(branch("root", `r${i}`), branch("root", `l${i}`));
    }
    for (let i = 0; i < 6; i++) {
      nodes.push(card(`u${i}`, i * 170 - 400, -200, { branch: "up" }), card(`d${i}`, i * 170 - 400, 200, { branch: "down" }));
      edges.push(branch("root", `u${i}`), branch("root", `d${i}`));
    }
    const after = laidOut(nodes, edges);
    const fan = after.filter((n) => /^[ud]/.test(n.id)).map(box);
    const sides = after.filter((n) => /^[rl]\d/.test(n.id)).map(box);
    for (const f of fan) for (const s of sides) expect(overlaps(f, s)).toBe(false);
    const topOfSides = Math.min(...sides.map((s) => s.y));
    const upBottom = Math.max(...after.filter((n) => n.id.startsWith("u")).map((n) => box(n).y + box(n).h));
    expect(upBottom).toBe(topOfSides - COUSIN_GAP); // just clear, not further
    const bottomOfSides = Math.max(...sides.map((s) => s.y + s.h));
    const downTop = Math.min(...after.filter((n) => n.id.startsWith("d")).map((n) => box(n).y));
    expect(downTop).toBe(bottomOfSides + COUSIN_GAP);
  });

  it("a narrow row stays right by the main idea when the side stacks don't reach it", () => {
    const after = laidOut();
    const root = box(after.find((n) => n.id === "root")!);
    const u = box(after.find((n) => n.id === "u1")!);
    expect(root.y - (u.y + u.h)).toBeLessThan(260); // one generation, not pushed past the stacks
  });

  // How far one lone branch sits from the main idea after Tidy — the distance a row
  // keeps when nothing is in its way.
  const lone = (kind: "up" | "down") => {
    const after = laidOut([ROOT(), card("v", 0, kind === "up" ? -200 : 200, { branch: kind })], [branch("root", "v")]);
    const v = box(after.find((n) => n.id === "v")!);
    return kind === "up" ? 0 - (v.y + v.h) : v.y - 56;
  };

  it("tall side stacks beside a narrow row (not under it) don't push it away", () => {
    const nodes = [ROOT(), card("u", 20, -200, { branch: "up" }), card("d", 20, 200, { branch: "down" })];
    const edges = [branch("root", "u"), branch("root", "d")];
    for (let i = 0; i < 8; i++) {
      nodes.push(card(`r${i}`, 260, i * 90 - 300), card(`l${i}`, -220, i * 90 - 300));
      edges.push(branch("root", `r${i}`), branch("root", `l${i}`));
    }
    const after = laidOut(nodes, edges);
    const u = box(after.find((n) => n.id === "u")!);
    const d = box(after.find((n) => n.id === "d")!);
    expect(0 - (u.y + u.h)).toBe(lone("up"));
    expect(d.y - 56).toBe(lone("down"));
  });

  it("a wide row over short side stacks sits as close as one lone branch — never pulled in", () => {
    const nodes = [ROOT(), card("r1", 260, 0), card("l1", -220, 0)];
    const edges = [branch("root", "r1"), branch("root", "l1")];
    for (let i = 0; i < 6; i++) {
      nodes.push(card(`u${i}`, i * 170 - 400, -200, { branch: "up" }), card(`d${i}`, i * 170 - 400, 200, { branch: "down" }));
      edges.push(branch("root", `u${i}`), branch("root", `d${i}`));
    }
    const after = laidOut(nodes, edges);
    const ups = after.filter((n) => /^u\d/.test(n.id)).map(box);
    const downs = after.filter((n) => /^d\d/.test(n.id)).map(box);
    const sides = after.filter((n) => /^[rl]1$/.test(n.id)).map(box);
    // The row does reach over the side cards…
    expect(Math.min(...ups.map((u) => u.x))).toBeLessThan(Math.min(...sides.map((s) => s.x)));
    expect(Math.max(...ups.map((u) => u.x + u.w))).toBeGreaterThan(Math.max(...sides.map((s) => s.x + s.w)));
    // …but they're well clear of it, so it stays one generation away.
    expect(0 - Math.max(...ups.map((u) => u.y + u.h))).toBe(lone("up"));
    expect(Math.min(...downs.map((d) => d.y)) - 56).toBe(lone("down"));
  });

  it("Balanced splits only the side branches; vertical ones keep growing up and down", () => {
    // u is the heaviest branch (3 leaves): counted in, it would tip the side split.
    const nodes = [
      ROOT(),
      ...[0, 1, 2, 3].map((i) => card(`r${i}`, 260, i * 90)),
      card("u", 0, -200, { branch: "up" }),
      ...["ua", "ub", "uc"].map((id, i) => card(id, i * 150 - 150, -340)),
      card("d", 0, 200, { branch: "down" }),
    ];
    const edges = [
      ...[0, 1, 2, 3].map((i) => branch("root", `r${i}`)),
      branch("root", "u"),
      ...["ua", "ub", "uc"].map((id) => branch("u", id)),
      branch("root", "d"),
    ];
    const left = balancedLeftIds("root", edges, new Set(["u", "d"]));
    expect([...left].sort()).toEqual(["r1", "r3"]);
    // Without the skip u would weigh down one side, and three of the four r's would go left.
    expect([...balancedLeftIds("root", edges)].filter((id) => id.startsWith("r"))).toHaveLength(3);
    const after = laidOut(nodes, edges, true);
    const root = box(after.find((n) => n.id === "root")!);
    expect(box(after.find((n) => n.id === "u")!).y + 40).toBeLessThanOrEqual(root.y);
    expect(box(after.find((n) => n.id === "d")!).y).toBeGreaterThanOrEqual(root.y + root.h);
    expect(after.filter((n) => /^r/.test(n.id) && n.position.x < 0)).toHaveLength(2);
  });

  it("top to bottom (and so radial) Tidy ignores the marks: everything goes below", () => {
    const positions = computeTreeLayout(orgNodes(), ORG_EDGES, "TB");
    for (const id of ["r1", "r2", "l1", "u1", "u2", "d1"]) expect(positions[id].y).toBeGreaterThanOrEqual(56);
  });

  it("Tidy branch on a vertical branch grows it up, moves its row neighbours aside, and leaves the sides", () => {
    const nodes = [
      ROOT(),
      card("r1", 260, 0),
      card("l1", -220, 0),
      card("u1", -40, -200, { branch: "up" }),
      card("a", -300, -260),
      card("b", -100, -500),
      card("c", 100, -260),
      card("u2", 90, -200, { branch: "up" }),
    ];
    const edges = [branch("root", "r1"), branch("root", "l1"), branch("root", "u1"), branch("u1", "a"), branch("u1", "b"), branch("u1", "c"), branch("root", "u2")];
    const out = computeSubtreeLayout(nodes, edges, "u1", () => ({}));
    expect(out.u1).toEqual({ x: -40, y: -200 });
    for (const id of ["a", "b", "c"]) expect(out[id].y + 40).toBeLessThanOrEqual(-200);
    expect(new Set([out.a.y, out.b.y, out.c.y]).size).toBe(1);
    expect(out.u2.x).toBeGreaterThanOrEqual(out.c.x + 120 + COUSIN_GAP); // moved past u1's branch
    expect(out.r1).toBeUndefined();
    expect(out.l1).toBeUndefined();
  });
});

describe("adding ideas", () => {
  it("↑ on a main idea grows a branch up from it, centred over it; ↓ grows one down — one undo step each", () => {
    load([ROOT(), card("r1", 260, 0)], [branch("root", "r1")]);
    const up = st().addDirectionalNode("root", "up")!;
    expect(at(up).data.branch).toBe("up");
    expect(st().edges.some((e) => e.source === "root" && e.target === up && !e.data?.kind)).toBe(true);
    expect(pos(up)).toEqual({ x: (160 - 180) / 2, y: -80 - 44 });
    expect([st().selectedNodeId, st().editingNodeId]).toEqual([up, up]);
    expect(history()).toBe(1);

    const down = st().addDirectionalNode("root", "down")!;
    expect(at(down).data.branch).toBe("down");
    expect(pos(down)).toEqual({ x: -10, y: 56 + 80 });
    st().undo();
    expect(st().nodes.some((n) => n.id === down)).toBe(false);
    expect(at(up).data.branch).toBe("up");
  });

  it("another one goes at the end of that row, past the branches already there, facing the main idea", () => {
    load(orgNodes(), ORG_EDGES);
    const id = st().addDirectionalNode("root", "up")!;
    // u2 ends at 220; the row's bottoms are at -140.
    expect(pos(id)).toEqual({ x: 220 + 46, y: -140 - 44 });
    const down = st().addDirectionalNode("root", "down")!;
    expect(pos(down)).toEqual({ x: 140 + 46, y: 200 });
    // Past the whole branch, not just its head: u2's child reaches out to 320.
    load([...orgNodes(), card("u2a", 200, -320)], [...ORG_EDGES, branch("u2", "u2a")]);
    expect(pos(st().addDirectionalNode("root", "up")!).x).toBe(320 + 46);
  });

  it("with ⇧, or in a top-to-bottom or radial tree, ↑/↓ add a first/last branch to the list instead", () => {
    const first = st().addDirectionalNode("root", "up", { inStack: true })!;
    expect(at(first).data.branch).toBeUndefined();
    expect(getChildIds(st().edges, "root")[0]).toBe(first);
    // On the lighter (left) side, one pitch above l1 — not lined up on u1, which sits
    // left of the main idea's x but is a vertical branch, not part of that list.
    expect(pos(first)).toEqual({ x: -220, y: 8 - 90 });
    for (const layout of ["TB", "radial"] as const) {
      load([card("root", 0, 0, { layout }), card("a", -100, 200), card("b", 100, 200)], [branch("root", "a"), branch("root", "b")]);
      const id = st().addDirectionalNode("root", "up")!;
      expect(at(id).data.branch).toBeUndefined();
    }
  });

  it("next to a vertical branch: another in the same row, room made in that row only", () => {
    const after = st().insertSibling("u1", "after")!;
    expect(at(after).data.branch).toBe("up");
    expect(pos(after).y).toBe(-180);
    expect(pos(after).x).toBe(-60 + 120 + 24);
    expect(pos("u2").x).toBeGreaterThanOrEqual(pos(after).x + 180 + 16);
    expect([pos("r1"), pos("r2"), pos("l1")]).toEqual([{ x: 260, y: -45 }, { x: 260, y: 45 }, { x: -220, y: 8 }]);
    const before = st().insertSibling("u1", "before")!;
    expect(at(before).data.branch).toBe("up");
    expect(pos(before).x).toBeLessThan(-60);
    const enter = st().addSiblingNode("d1")!;
    expect(at(enter).data.branch).toBe("down");
    expect(getChildIds(st().edges, "root")).toContain(enter);
    // Deeper inside a vertical branch: an ordinary sibling (the mark is only on the head).
    expect(at(st().insertSibling("u1a", "after")!).data.branch).toBeUndefined();
    // A mark that doesn't count (the main idea was tidied top to bottom) isn't copied.
    load(
      [card("root", 0, 0, { layout: "TB" }), card("a", -100, 200, { branch: "up" }), card("b", 100, 200)],
      [branch("root", "a"), branch("root", "b")],
    );
    expect(at(st().insertSibling("a", "after")!).data.branch).toBeUndefined();
    expect(at(st().insertSibling("a", "before")!).data.branch).toBeUndefined();
  });

  it("inside a vertical branch, a new child goes on growing up or down; a “+” beside it goes beside", () => {
    const up1 = st().addChildNode("u1")!;
    expect(pos(up1).y + 44).toBeLessThanOrEqual(pos("u1").y);
    expect(at(up1).data.branch).toBeUndefined();
    expect(pos(up1).x).toBeGreaterThan(-60 + 120); // next in the row, past u1a
    expect(pos(up1).y + 44).toBe(pos("u1a").y + 40); // bottoms lined up
    const fresh = st().addChildNode("u2")!;
    expect(pos(fresh)).toEqual({ x: 100 + (120 - 180) / 2, y: -180 - 80 - 44 });
    const down1 = st().addChildNode("d1a")!;
    expect(pos(down1).y).toBeGreaterThanOrEqual(330 + 40);
    const beside = st().addDirectionalNode("u2", "left")!;
    expect(pos(beside).x).toBeLessThan(100);
    expect(pos(beside).y).toBe(-180);
    expect(childFlow(st().nodes, st().edges, "u2")).toBe("up");
    expect(childFlow(st().nodes, st().edges, "d1")).toBe("down");
    expect(childFlow(st().nodes, st().edges, "root")).toBe("side");
  });

  it("side placement doesn't count the vertical branches, wherever they sit", () => {
    // Both vertical branches sit left of the main idea's left edge: by position alone
    // they'd count as left branches.
    load(
      [ROOT(), card("r1", 260, 0), card("u1", -150, -180, { branch: "up" }), card("d1", -150, 200, { branch: "down" })],
      [branch("root", "r1"), branch("root", "u1"), branch("root", "d1")],
    );
    expect(countChildrenOnSide(st().nodes, st().edges, "root", "left")).toBe(0);
    expect(pickChildSide(st().nodes, st().edges, "root")).toBe("left");
    const id = st().addChildNode("root")!;
    expect(pos(id).x).toBeLessThan(0);
    // As the first (only) idea on that side: centred beside the main idea — not below
    // u1 and d1, which aren't on that side.
    const slot = nextChildSlot(st().nodes, st().edges, "root", id, "left", "side");
    expect(slot).toEqual({ x: -80 - 180, y: (56 - 44) / 2 });
  });
});

describe("moving ideas", () => {
  it("re-parented: a vertical branch hung elsewhere becomes ordinary; an idea hung on one goes above it", () => {
    expect(st().reparentNode("u2", "r1")).toBe(true);
    expect(at("u2").data.branch).toBeUndefined();
    expect(st().reparentNode("r2", "u1")).toBe(true);
    expect(pos("r2").y + 40).toBeLessThanOrEqual(pos("u1").y);
    expect(st().reparentNode("d1", null)).toBe(true);
    expect(at("d1").data.branch).toBeUndefined();
    // Hung on one with nothing under it yet: centred right above it.
    loadOrg();
    expect(st().reparentNode("r2", "u2")).toBe(true);
    expect(pos("r2")).toEqual({ x: 100, y: -180 - 80 - 40 });
  });

  it("outline Tab and Shift+Tab: in under one, out next to one (in its row), out to a main idea of its own", () => {
    expect(st().indentNode("u2")).toBe(true); // u2's previous sibling is u1
    expect(at("u2").data.branch).toBeUndefined();
    expect(pos("u2").y + 40).toBeLessThanOrEqual(pos("u1").y);
    loadOrg();
    expect(st().outdentNode("u1a")).toBe(true);
    expect(at("u1a").data.branch).toBe("up");
    expect(pos("u1a").y).toBe(-180);
    expect(pos("u1a").x).toBe(-60 + 120 + 24);
    expect([pos("r1"), pos("l1")]).toEqual([{ x: 260, y: -45 }, { x: -220, y: 8 }]);
    expect(st().outdentNode("u1")).toBe(true);
    expect(at("u1").data.branch).toBeUndefined();
    expect(getChildIds(st().edges, "root")).not.toContain("u1");
    // Out next to an idea whose mark doesn't count (a top-to-bottom main idea): ordinary.
    load(
      [card("root", 0, 0, { layout: "TB" }), card("a", -100, 200, { branch: "up" }), card("a1", -100, 340), card("b", 100, 200)],
      [branch("root", "a"), branch("a", "a1"), branch("root", "b")],
    );
    expect(st().outdentNode("a1")).toBe(true);
    expect(getChildIds(st().edges, "root")).toContain("a1");
    expect(at("a1").data.branch).toBeUndefined();
  });

  it("⌥↑/↓: two vertical branches trade places along their row; a vertical and a side one only in the order", () => {
    // Order: r1, r2, l1, u1, u2, d1 — u1/u2 are neighbours, l1/u1 too.
    expect(st().moveSibling("u2", "up")).toBe(true);
    expect(pos("u2").x).toBe(-60);
    expect(pos("u1").x).toBeGreaterThan(-60 + 120);
    loadOrg();
    expect(st().moveSibling("u1", "up")).toBe(true);
    expect(getChildIds(st().edges, "root").slice(0, 4)).toEqual(["r1", "r2", "u1", "l1"]);
    expect([pos("u1"), pos("l1")]).toEqual([{ x: -60, y: -180 }, { x: -220, y: 8 }]);
  });

  it("Duplicate: the copy of a vertical branch joins its row, past the original's branch", () => {
    const result = st().duplicateSelection(["u1"]);
    expect(result.ok).toBe(true);
    const copy = result.ok ? result.topIds[0] : "";
    expect(at(copy).data.branch).toBe("up");
    expect(pos(copy).y).toBe(-180);
    expect(pos(copy).x).toBe(-60 + 120 + 24);
    expect([pos("r1"), pos("r2"), pos("l1")]).toEqual([{ x: 260, y: -45 }, { x: 260, y: 45 }, { x: -220, y: 8 }]);
  });

  it("Paste: a copied vertical branch arrives as an ordinary one; a whole copied tree keeps its own", () => {
    const one = buildClipboard(st().nodes, st().edges, [], ["u1"], "m1")!;
    const under = st().pasteNodes(one, { parentId: "root" });
    const top = under.ok ? under.topIds[0] : "";
    expect(at(top).data.branch).toBeUndefined();
    expect(pos(top).x).toBeLessThan(0); // the lighter (left) side
    const free = st().pasteNodes(one, { at: { x: 900, y: 900 } });
    expect(at(free.ok ? free.topIds[0] : "").data.branch).toBeUndefined();
    // Pasted under an up branch with nothing under it yet: centred right above it.
    const onU2 = st().pasteNodes(one, { parentId: "u2" });
    const pastedTop = at(onU2.ok ? onU2.topIds[0] : "");
    const size = getNodeSize(pastedTop);
    expect(pastedTop.position).toEqual({ x: 100 + (120 - size.width) / 2, y: -180 - 80 - size.height });
    const all = buildClipboard(st().nodes, st().edges, [], ["root"], "m1")!;
    const tree = st().pasteNodes(all, { at: { x: 2000, y: 0 } });
    expect(tree.ok).toBe(true);
    const copied = st().nodes.filter((n) => tree.ok && [...tree.idMap.values()].includes(n.id));
    expect(copied.filter((n) => n.data.branch === "up")).toHaveLength(2);
    expect(copied.filter((n) => n.data.branch === "down")).toHaveLength(1);
  });
});

describe("dragging", () => {
  function renderCanvas() {
    return render(
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <MindmapCanvas endpoint="/api/mindmaps/m1" />
        </div>
      </ReactFlowProvider>,
    );
  }
  type Drag = (event: unknown, node: MindmapNode, nodes: MindmapNode[]) => void;
  const flow = () => seen.flow.at(-1)!;
  const shown = (id: string) => (flow().nodes as MindmapNode[]).find((n) => n.id === id)!;
  // React Flow moves the dragged idea itself; the canvas's own handlers do the rest.
  function drag(id: string, to: { x: number; y: number }) {
    const node = shown(id);
    act(() => (flow().onNodeDragStart as Drag)({ altKey: false }, node, [node]));
    act(() => st().moveNodesBy({ [id]: node.position }, { x: to.x - node.position.x, y: to.y - node.position.y }));
    const moved = { ...node, position: to };
    act(() => (flow().onNodeDragStop as Drag)({ altKey: false }, moved, [moved]));
  }

  it("a side branch dragged into the column above becomes a vertical branch — undone with the drag", () => {
    renderCanvas();
    drag("r1", { x: 20, y: -400 });
    expect(at("r1").data.branch).toBe("up");
    st().undo();
    expect(at("r1").data.branch).toBeUndefined();
    expect(pos("r1")).toEqual({ x: 260, y: -45 });
  });

  it("a vertical branch dragged out to a side becomes a side branch; below, a down branch", () => {
    renderCanvas();
    drag("u2", { x: 400, y: -300 });
    expect(at("u2").data.branch).toBeUndefined();
    drag("u1", { x: 0, y: 400 });
    expect(at("u1").data.branch).toBe("down");
  });

  it("nudged within its region, or dropped over the main idea, nothing changes", () => {
    renderCanvas();
    drag("u1", { x: -70, y: -200 }); // u1 starts left of the main idea's left edge: still there
    expect(at("u1").data.branch).toBe("up");
    drag("u2", { x: 10, y: 10 });
    expect(at("u2").data.branch).toBe("up");
    drag("r1", { x: 300, y: -400 });
    expect(at("r1").data.branch).toBeUndefined(); // still right of the main idea
  });

  it("a wide row's outer idea, out past the main idea's side, can be nudged and stays in its row", () => {
    // u3 is an up branch lying wholly right of the main idea (x ≥ 160): by region it's
    // "right", and a nudge that keeps it there mustn't turn it into a side branch.
    load([...orgNodes(), card("u3", 200, -180, { branch: "up" })], [...ORG_EDGES, branch("root", "u3")]);
    renderCanvas();
    drag("u3", { x: 230, y: -200 });
    expect(at("u3").data.branch).toBe("up");
  });

  it("view-only: nothing settles", () => {
    load(orgNodes(), ORG_EDGES, true);
    useEditorStore.setState({ nodes: st().nodes.map((n) => (n.id === "r1" ? { ...n, position: { x: 20, y: -400 } } : n)) });
    st().settleBranches({ r1: "right" });
    expect(at("r1").data.branch).toBeUndefined();
    useEditorStore.setState({ readOnly: false });
    st().settleBranches({ r1: "right" });
    expect(at("r1").data.branch).toBe("up");
  });

  it("only a main idea's own children, and only in a tree reading left-right", () => {
    const nodes = orgNodes();
    expect(Object.keys(rootRegions(nodes, ORG_EDGES, ["u1a", "root", "r1", "u1"])).sort()).toEqual(["r1", "u1"]);
    // r1x hangs off r1, in the main idea's left-right tree — not the main idea's own child.
    const deep = [...nodes, card("r1x", 500, -45)];
    expect(rootRegions(deep, [...ORG_EDGES, branch("r1", "r1x")], ["r1x"])).toEqual({});
    const tb = nodes.map((n) => (n.id === "root" ? { ...n, data: { ...n.data, layout: "TB" as const } } : n));
    expect(rootRegions(tb, ORG_EDGES, ["r1", "u1"])).toEqual({});
    expect(settledBranches(nodes, ORG_EDGES, { r1: "left", nope: "up" }).get("r1")).toBeUndefined(); // already a side branch
  });

  it("regions: beside first, then above or below within the main idea's column", () => {
    const root = { position: { x: 0, y: 0 }, width: 160, height: 56 };
    const at2 = (x: number, y: number) => regionAround({ position: { x, y }, width: 100, height: 40 }, root);
    expect([at2(160, -500), at2(-100, 500), at2(30, -40), at2(30, 56), at2(30, 10)]).toEqual(["right", "left", "up", "down", "over"]);
    expect([at2(159, -500), at2(-99, 500), at2(30, -39), at2(30, 55)]).toEqual(["up", "down", "over", "over"]);
  });
});

describe("keyboard", () => {
  const press = (init: KeyboardEventInit) =>
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

  it("⌘↑ on a main idea grows a branch up; ⇧⌘↑ adds a first branch to its list instead", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().selectNode("root");
    press({ key: "ArrowUp", metaKey: true });
    expect(at(st().selectedNodeId!).data.branch).toBe("up");
    useEditorStore.setState({ editingNodeId: null });
    st().selectNode("root");
    press({ key: "ArrowUp", metaKey: true, shiftKey: true });
    const first = st().selectedNodeId!;
    expect(at(first).data.branch).toBeUndefined();
    expect(getChildIds(st().edges, "root")[0]).toBe(first);
  });

  it("⇧⌘↓ on a branch adds a sibling below, like ⌘↓; ⇧⌘← still just moves the selection", () => {
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
    st().selectNode("r1");
    const before = st().nodes.length;
    press({ key: "ArrowDown", ctrlKey: true, shiftKey: true });
    const added = st().selectedNodeId!;
    expect(st().nodes).toHaveLength(before + 1); // a new idea — not the selection moving to r2
    expect(getChildIds(st().edges, "root").slice(0, 3)).toEqual(["r1", added, "r2"]);
    useEditorStore.setState({ editingNodeId: null });
    const count = st().nodes.length;
    st().selectNode("root");
    press({ key: "ArrowLeft", metaKey: true, shiftKey: true });
    expect(st().nodes).toHaveLength(count);
    expect(st().selectedNodeId).toBe("l1");
  });
});

describe("stored", () => {
  it("up/down are saved, exported and imported; nothing else is accepted", () => {
    const content = { nodes: orgNodes().map((n) => ({ ...n, measured: undefined })), edges: ORG_EDGES };
    const stored = storedContentSchema.parse(content);
    expect(stored.nodes.find((n) => n.id === "u1")!.data.branch).toBe("up");
    const strict = mindmapContentSchema.parse(content);
    const back = parseJsonImport(exportToJson("Org", strict)).content;
    expect(back.nodes.find((n) => n.id === "d1")!.data).toMatchObject({ branch: "down" });
    const bad = { nodes: [card("x", 0, 0, { branch: "left" as unknown as "up" })], edges: [] };
    expect(mindmapContentSchema.safeParse(bad).success).toBe(false);
    expect(CONTENT_FORMAT_VERSION).toBe(1);
  });

  it("a map from before 3-4 carries no mark, and every stack key is what it was", () => {
    const old = mindmapContentSchema.parse({ nodes: [{ ...card("a", 0, 0), measured: undefined }], edges: [] });
    expect("branch" in old.nodes[0].data).toBe(false);
    const parent = { position: { x: 0 } };
    expect(stackKey(new Map(), { id: "a", position: { x: 10 } }, parent, "y")).toBe("right");
    expect(stackKey(new Map(), { id: "a", position: { x: -10 } }, parent, "y")).toBe("left");
    expect(stackKey(new Map(), { id: "a", position: { x: -10 } }, parent, "x")).toBe("row");
    expect(stackKey(new Map([["a", "up" as const]]), { id: "a", position: { x: 10 } }, parent, "y")).toBe("up");
    expect(getSubtreeIds(ORG_EDGES, "u1")).toEqual(["u1", "u1a"]);
  });
});
