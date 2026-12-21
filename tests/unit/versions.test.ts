import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  isPositionOnlyChange,
  pruneMindmapVersions,
  selectVersionsToKeep,
  snapshotMindmapVersion,
  POSITION_ONLY_COALESCE_MS,
} from "@/lib/mindmap/versions";
import { encodeContent } from "@/lib/mindmap/content-codec";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 20, 12, 30);

function content(nodes: { id: string; label?: string; x?: number }[], edges: [string, string][] = []) {
  return encodeContent({
    nodes: nodes.map((n) => ({ id: n.id, type: "mindmapNode" as const, position: { x: n.x ?? 0, y: 0 }, data: { label: n.label ?? n.id } })),
    edges: edges.map(([s, t]) => ({ id: `e_${s}_${t}`, type: "mindmapEdge" as const, source: s, target: t })),
  });
}

type Row = { id: string; mindmapId: string; title: string; content: string; createdAt: Date };
function fakeDb(rows: Row[] = []) {
  let seq = 0;
  const db = {
    rows,
    mindmapVersion: {
      findFirst: vi.fn(async () => [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null),
      findMany: vi.fn(async () => rows.map((r) => ({ id: r.id, createdAt: r.createdAt }))),
      create: vi.fn(async ({ data }: { data: Omit<Row, "id"> }) => {
        const row = { ...data, id: `v${++seq}` };
        rows.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
        const before = rows.length;
        for (const id of where.id.in) rows.splice(rows.findIndex((r) => r.id === id), 1);
        return { count: before - rows.length };
      }),
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return db as typeof db & any;
}

describe("selectVersionsToKeep (retention by age)", () => {
  const at = (id: string, agoMs: number) => ({ id, createdAt: new Date(NOW - agoMs) });

  it("keeps everything from the last hour, newest 30 at most", () => {
    const recent = Array.from({ length: 40 }, (_, i) => at(`r${i}`, i * MIN));
    const keep = selectVersionsToKeep(recent, NOW);
    expect(keep.size).toBe(30);
    expect(keep.has("r0")).toBe(true);
    expect(keep.has("r29")).toBe(true);
    expect(keep.has("r30")).toBe(false);
  });

  it("then one per hour for 48 h (the newest in each hour)", () => {
    // 2 h ago at :10 and :50 of the same clock hour → one survives, the later one.
    const hourStart = Math.floor((NOW - 3 * HOUR) / HOUR) * HOUR;
    const a = { id: "early", createdAt: new Date(hourStart + 10 * MIN) };
    const b = { id: "late", createdAt: new Date(hourStart + 50 * MIN) };
    const keep = selectVersionsToKeep([a, b], NOW);
    expect([...keep]).toEqual(["late"]);
  });

  it("then one per day for 30 days, then one per week; never more than 200", () => {
    const dayStart = Math.floor((NOW - 5 * DAY) / DAY) * DAY;
    const sameDay = [
      { id: "d-morning", createdAt: new Date(dayStart + 8 * HOUR) },
      { id: "d-evening", createdAt: new Date(dayStart + 20 * HOUR) },
    ];
    expect([...selectVersionsToKeep(sameDay, NOW)]).toEqual(["d-evening"]);

    const years = Array.from({ length: 400 }, (_, i) => at(`w${i}`, 31 * DAY + i * 7 * DAY));
    const keep = selectVersionsToKeep(years, NOW);
    expect(keep.size).toBe(200);
    expect(keep.has("w0")).toBe(true);
    expect(keep.has("w399")).toBe(false);
  });
});

describe("isPositionOnlyChange", () => {
  it("true when only positions differ; false for a rename, a new node or a new edge", () => {
    const base = content([{ id: "a" }, { id: "b" }]);
    expect(isPositionOnlyChange(base, content([{ id: "a", x: 50 }, { id: "b", x: 90 }]))).toBe(true);
    expect(isPositionOnlyChange(base, content([{ id: "a", label: "ကျောင်း" }, { id: "b" }]))).toBe(false);
    expect(isPositionOnlyChange(base, content([{ id: "a" }, { id: "b" }, { id: "c" }]))).toBe(false);
    expect(isPositionOnlyChange(base, content([{ id: "a" }, { id: "b" }], [["a", "b"]]))).toBe(false);
  });
});

describe("snapshotMindmapVersion", () => {
  it("first save creates a version", async () => {
    const db = fakeDb();
    await snapshotMindmapVersion("m1", "Plan", content([{ id: "a" }]), { db, now: NOW });
    expect(db.rows).toHaveLength(1);
  });

  it("identical content adds nothing (key order doesn't matter)", async () => {
    const c = content([{ id: "a" }]);
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(c)).reverse()));
    const db = fakeDb([{ id: "v0", mindmapId: "m1", title: "Plan", content: c, createdAt: new Date(NOW - HOUR) }]);
    await snapshotMindmapVersion("m1", "Plan", reordered, { db, now: NOW });
    expect(db.rows).toHaveLength(1);
    expect(db.mindmapVersion.create).not.toHaveBeenCalled();
  });

  it("a move within 2 min updates the latest version instead of adding one", async () => {
    const db = fakeDb([{ id: "v0", mindmapId: "m1", title: "Plan", content: content([{ id: "a" }]), createdAt: new Date(NOW - MIN) }]);
    const moved = content([{ id: "a", x: 120 }]);
    await snapshotMindmapVersion("m1", "Plan", moved, { db, now: NOW });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ id: "v0", content: moved, createdAt: new Date(NOW) });
  });

  it("a move after 2 min, or a real edit at any time, adds a new version", async () => {
    const old = new Date(NOW - POSITION_ONLY_COALESCE_MS - 1);
    const db = fakeDb([{ id: "v0", mindmapId: "m1", title: "Plan", content: content([{ id: "a" }]), createdAt: old }]);
    await snapshotMindmapVersion("m1", "Plan", content([{ id: "a", x: 5 }]), { db, now: NOW });
    expect(db.rows).toHaveLength(2);

    await snapshotMindmapVersion("m1", "Plan", content([{ id: "a", x: 5, label: "renamed" }]), { db, now: NOW + 1000 });
    expect(db.rows).toHaveLength(3);
  });

  it("prunes by age after adding", async () => {
    const rows: Row[] = Array.from({ length: 5 }, (_, i) => ({
      id: `old${i}`,
      mindmapId: "m1",
      title: "Plan",
      content: content([{ id: `n${i}` }]),
      createdAt: new Date(NOW - 10 * DAY - i * MIN), // all on one day → one survives
    }));
    const db = fakeDb(rows);
    await snapshotMindmapVersion("m1", "Plan", content([{ id: "new" }]), { db, now: NOW });
    expect(db.rows.map((r: Row) => r.id).sort()).toEqual(["old0", "v1"]);
  });

  it("pruneMindmapVersions does nothing when everything is kept", async () => {
    const db = fakeDb([{ id: "v0", mindmapId: "m1", title: "Plan", content: content([{ id: "a" }]), createdAt: new Date(NOW) }]);
    await pruneMindmapVersions("m1", { db, now: NOW });
    expect(db.mindmapVersion.deleteMany).not.toHaveBeenCalled();
  });
});
