import type { AttachmentRecord, MindmapEdge, MindmapNode } from "@/types/mindmap";

// Dev-only (2b-19): a believable map of any size for benchmarks — a few main ideas,
// branches 3–6 wide and up to ~8 deep, Burmese and English labels, notes, tasks,
// some link lines, pictures and files. Seeded, so every run measures the same map.

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ["ခရီးစဉ်", "Budget", "ဈေးကွက်", "Research", "အစီအစဉ်", "Launch", "ငွေကြေး", "Design", "သင်ခန်းစာ", "Notes"];

export interface GeneratedMap {
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  attachments: AttachmentRecord[];
}

export function generateMap(count: number, { collapsedShare = 0.1, seed = 7 } = {}): GeneratedMap {
  const rand = mulberry32(seed);
  const nodes: MindmapNode[] = [];
  const edges: MindmapEdge[] = [];
  const attachments: AttachmentRecord[] = [];
  const depth: number[] = [];
  const childCount: number[] = [];
  const mains = Math.max(1, Math.min(3, Math.floor(count / 50)));

  for (let i = 0; i < count; i++) {
    const id = `n${i}`;
    let parent = -1;
    if (i >= mains) {
      // An earlier idea that still has room and isn't too deep; the newest ones first,
      // so branches grow deep as well as wide.
      for (let tries = 0; tries < 20 && parent < 0; tries++) {
        const pick = Math.max(0, i - 1 - Math.floor(rand() * Math.min(i, 40)));
        if (depth[pick] < 8 && childCount[pick] < 3 + Math.floor(rand() * 4)) parent = pick;
      }
      if (parent < 0) parent = Math.floor(rand() * mains);
    }
    depth.push(parent < 0 ? 0 : depth[parent] + 1);
    childCount.push(0);
    if (parent >= 0) childCount[parent]++;
    nodes.push({
      id,
      type: "mindmapNode",
      position: { x: depth[i] * 260, y: i * 56 },
      measured: { width: 180, height: 44 },
      data: {
        label: `${WORDS[i % WORDS.length]} ${i}`,
        color: ["#6366f1", "#22c55e", "#f97316", "#0ea5e9"][i % 4],
        ...(i % 7 === 0 ? { note: `မှတ်စု note ${i}` } : {}),
        ...(i % 5 === 0 ? { task: { done: i % 10 === 0 } } : {}),
      },
    });
    if (parent >= 0) {
      edges.push({ id: `e${parent}-${i}`, type: "mindmapEdge", source: `n${parent}`, target: id });
    }
    if (i % 20 === 3) {
      attachments.push({ id: `a${i}`, nodeId: id, name: `p${i}.png`, url: `/u/p${i}.png`, size: 1000 + i, mimeType: "image/png" });
    }
    if (i % 40 === 11) {
      attachments.push({ id: `f${i}`, nodeId: id, name: `d${i}.pdf`, url: `/u/d${i}.pdf`, size: 5000 + i, mimeType: "application/pdf" });
    }
  }
  for (let i = 25; i < count; i += 25) {
    const target = Math.floor(rand() * count);
    if (target !== i) {
      edges.push({ id: `l${i}-${target}`, type: "mindmapEdge", source: `n${i}`, target: `n${target}`, data: { kind: "link" } });
    }
  }
  // Fold a share of the ideas that have branches.
  const parents = nodes.filter((_, i) => childCount[i] > 0 && depth[i] > 0);
  const fold = new Set(parents.filter((_, k) => k % Math.round(1 / collapsedShare) === 0).map((n) => n.id));
  const folded = nodes.map((n) => (fold.has(n.id) ? { ...n, data: { ...n.data, collapsed: true } } : n));
  return { nodes: folded, edges, attachments };
}

/** The store after one drag frame: one idea moved, so a new nodes array (edges kept). */
export function moveOne(nodes: MindmapNode[], index: number): MindmapNode[] {
  return nodes.map((n, i) => (i === index ? { ...n, position: { x: n.position.x + 1, y: n.position.y } } : n));
}
