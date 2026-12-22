import { tree as d3Tree, stratify } from "d3-hierarchy";

import type { MindmapNode, MindmapEdge } from "@/types/mindmap";
import { getParentId, getSubtreeIds } from "@/lib/mindmap/tree-utils";
import {
  classifyRoots,
  placeSatellites,
  placeTrees,
  sizeLookup,
  type NodePositions,
} from "@/lib/mindmap/layout-forest";

const RADIUS_STEP = 220; // minimum distance between rings (ordinary cards keep their familiar rings)
const RING_GAP = 32; // clear space between one ring's cards and the next ring's
const ARC_GAP = 24; // clear space between neighbours on the same ring

interface FlatNode {
  id: string;
  parentId: string | null;
}

// One root's subtree around its root's centre (0, 0). Angles come from the same
// Reingold–Tilford tree as layout-tree.ts read in polar coordinates; each ring's
// radius is then just big enough for its cards: clear of the ring inside it, and with
// room between neighbours along the ring. Cards are centred on their point.
function layoutOneCluster(
  subNodes: MindmapNode[],
  subEdges: MindmapEdge[],
  sizeOf: (id: string) => { width: number; height: number },
): NodePositions {
  const flat: FlatNode[] = subNodes.map((n) => ({ id: n.id, parentId: getParentId(subEdges, n.id) }));
  const stratified = stratify<FlatNode>()
    .id((d) => d.id)
    .parentId((d) => d.parentId)(flat);

  const layout = d3Tree<FlatNode>()
    .size([2 * Math.PI, 1])
    .separation((a, b) => (a.parent === b.parent ? 1 : 2) / a.depth);
  const laidOut = layout(stratified);

  // Half the card's diagonal: a circle that contains it whichever way it faces.
  const reach = (id: string) => Math.hypot(sizeOf(id).width, sizeOf(id).height) / 2;
  const rings: { id: string; angle: number }[][] = [];
  laidOut.each((node) => (rings[node.depth] ??= []).push({ id: node.data.id, angle: node.x }));

  const radii = [0];
  for (let d = 1; d < rings.length; d++) {
    const inner = Math.max(...rings[d - 1].map((n) => reach(n.id)));
    const outer = Math.max(...rings[d].map((n) => reach(n.id)));
    let r = Math.max(radii[d - 1] + RADIUS_STEP, radii[d - 1] + inner + outer + RING_GAP);
    const ring = [...rings[d]].sort((a, b) => a.angle - b.angle);
    if (ring.length >= 2) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const gap = (b.angle - a.angle + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
        const chordPerRadius = 2 * Math.sin(Math.min(gap, Math.PI) / 2);
        r = Math.max(r, (reach(a.id) + reach(b.id) + ARC_GAP) / chordPerRadius);
      });
    }
    radii[d] = r;
  }

  const positions: NodePositions = {};
  laidOut.each((node) => {
    const angle = node.x - Math.PI / 2; // rotate so the first child starts at the top
    const radius = radii[node.depth];
    const { width, height } = sizeOf(node.data.id);
    positions[node.data.id] = {
      x: radius * Math.cos(angle) - width / 2,
      y: radius * Math.sin(angle) - height / 2,
    };
  });
  return positions;
}

// Each primary idea's tree becomes its own radial cluster, centred where its root is
// now; clusters move apart (downwards) only where they'd overlap, childless free items
// stay put and childless items linked to a cluster keep their place beside it — the
// same rules as the tree layouts (layout-forest.ts).
export function computeRadialLayout(nodes: MindmapNode[], edges: MindmapEdge[]): NodePositions {
  const { trees, satellites } = classifyRoots(nodes, edges);
  if (trees.length === 0 && satellites.length === 0) return {};
  const sizeOf = sizeLookup(nodes);

  const clusters = trees.map((root) => {
    const ids = new Set(getSubtreeIds(edges, root.id));
    const relative = layoutOneCluster(
      nodes.filter((n) => ids.has(n.id)),
      edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
      sizeOf,
    );
    const at = relative[root.id];
    const dx = root.position.x - at.x;
    const dy = root.position.y - at.y;
    const positions: NodePositions = {};
    for (const [id, p] of Object.entries(relative)) positions[id] = { x: p.x + dx, y: p.y + dy };
    return { rootId: root.id, positions };
  });

  const positions = placeTrees(clusters, "y", sizeOf);
  // Each laid-out node's cluster root, so a side note can lean away from its centre.
  const rootOf = new Map<string, string>();
  for (const c of clusters) for (const id of Object.keys(c.positions)) rootOf.set(id, c.rootId);
  const centreOf = (anchorId: string) => {
    const rootId = rootOf.get(anchorId);
    return rootId ? positions[rootId] : undefined;
  };
  return { ...positions, ...placeSatellites(satellites, positions, nodes, "y", sizeOf, ARC_GAP, centreOf) };
}
