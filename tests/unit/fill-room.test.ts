// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { fillRoomOnce, forgetFilledRooms, roomDocument } from "@/lib/liveblocks/fill-room";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

// A new room is filled once, on the server, from the saved map (DECISION_LOG #321).

const nodes = [
  { id: "root", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "ခရီး Trip", note: undefined, tags: ["a", "b"], icon: null } },
  { id: "n1", type: "mindmapNode", position: { x: 300, y: -40 }, data: { label: "ဗီဇာ Visa", task: { done: false } } },
] as unknown as MindmapNode[];
const edges = [{ id: "e1", type: "mindmapEdge", source: "root", target: "n1", data: { kind: "link", label: "needs" } }] as unknown as MindmapEdge[];
const title = "ခရီးစဉ် Trip plan";

type Plain = { liveblocksType?: string; data?: unknown } | unknown;
/** Liveblocks' plain storage format back to JSON — what a tab's toJSON() would give. */
function toJson(value: Plain): unknown {
  if (value && typeof value === "object" && "liveblocksType" in value) {
    const v = value as { liveblocksType: string; data: unknown };
    if (v.liveblocksType === "LiveList") return (v.data as Plain[]).map(toJson);
    return Object.fromEntries(Object.entries(v.data as Record<string, Plain>).map(([k, x]) => [k, toJson(x)]));
  }
  return value;
}

describe("the room's storage, built as @liveblocks/zustand builds it", () => {
  it("every list a LiveList, every object a LiveObject — so later edits stay per idea", () => {
    const doc = roomDocument({ nodes, edges, title }) as unknown as {
      liveblocksType: string;
      data: { nodes: { liveblocksType: string; data: { liveblocksType: string; data: Record<string, { liveblocksType?: string }> }[] }; edges: { liveblocksType: string } };
    };
    expect(doc.liveblocksType).toBe("LiveObject");
    // The keys liveblocks-store keeps in the room (its storageMapping), the title a plain string.
    expect(Object.keys(doc.data)).toEqual(["nodes", "edges", "title"]);
    expect((doc.data as unknown as { title: unknown }).title).toBe(title);
    expect(doc.data.nodes.liveblocksType).toBe("LiveList");
    expect(doc.data.edges.liveblocksType).toBe("LiveList");
    const root = doc.data.nodes.data[0];
    expect(root.liveblocksType).toBe("LiveObject");
    expect(root.data.position.liveblocksType).toBe("LiveObject");
    expect(root.data.data.liveblocksType).toBe("LiveObject");
    expect((root.data.data as unknown as { data: { tags: { liveblocksType: string } } }).data.tags.liveblocksType).toBe("LiveList");
  });

  it("and which saved copy it is, when known (3w-1b) — a room from before has none", () => {
    expect(toJson(roomDocument({ nodes, edges, title, savedAt: "2026-12-21T08:00:00.000Z" }))).toEqual(
      JSON.parse(JSON.stringify({ nodes, edges, title, savedAt: "2026-12-21T08:00:00.000Z" })),
    );
    expect(toJson(roomDocument({ nodes, edges, title }))).not.toHaveProperty("savedAt");
  });

  it("holds exactly the map and its title — Burmese as written, nulls kept, missing fields left out", () => {
    expect(toJson(roomDocument({ nodes, edges, title }))).toEqual(JSON.parse(JSON.stringify({ nodes, edges, title })));
    expect(toJson(roomDocument({ nodes: [], edges: [], title: "" }))).toEqual({ nodes: [], edges: [], title: "" });
  });
});

class LiveblocksStatusError extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

function fakeClient() {
  return {
    initializeStorageDocument: vi.fn(async (...args: unknown[]) => (void args, {})),
    getOrCreateRoom: vi.fn(async (...args: unknown[]) => (void args, {})),
  };
}
const ROOM = "mindmap:m1";
const run = (client: ReturnType<typeof fakeClient>, room = ROOM, timeoutMs?: number) =>
  fillRoomOnce(client as never, room, { nodes, edges, title }, timeoutMs ? { timeoutMs } : {});

describe("fillRoomOnce", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    forgetFilledRooms();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it("an empty room is filled with the map; asked again, nothing is sent", async () => {
    const client = fakeClient();
    expect(await run(client)).toBe("filled");
    expect(client.initializeStorageDocument).toHaveBeenCalledTimes(1);
    const [room, doc, opts] = client.initializeStorageDocument.mock.calls[0] as [string, unknown, { signal: AbortSignal }];
    expect(room).toBe(ROOM);
    expect(doc).toEqual(roomDocument({ nodes, edges, title }));
    expect(opts.signal).toBeInstanceOf(AbortSignal);
    expect(client.getOrCreateRoom).not.toHaveBeenCalled();
    expect(await run(client)).toBe("already");
    expect(client.initializeStorageDocument).toHaveBeenCalledTimes(1);
  });

  it("a room that doesn't exist yet is made (private) and then filled", async () => {
    const client = fakeClient();
    client.initializeStorageDocument.mockRejectedValueOnce(new LiveblocksStatusError(404));
    expect(await run(client)).toBe("filled");
    expect(client.getOrCreateRoom).toHaveBeenCalledTimes(1);
    expect(client.getOrCreateRoom.mock.calls[0].slice(0, 2)).toEqual([ROOM, { defaultAccesses: [] }]);
    expect(client.initializeStorageDocument).toHaveBeenCalledTimes(2);
    expect(client.getOrCreateRoom.mock.invocationCallOrder[0]).toBeLessThan(client.initializeStorageDocument.mock.invocationCallOrder[1]);
  });

  it("a room that already holds something is left alone — and remembered", async () => {
    const client = fakeClient();
    client.initializeStorageDocument.mockRejectedValueOnce(new LiveblocksStatusError(409));
    expect(await run(client)).toBe("already");
    expect(await run(client)).toBe("already");
    expect(client.initializeStorageDocument).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("two requests at once: the one that finds it filled meanwhile says so", async () => {
    const client = fakeClient();
    client.initializeStorageDocument
      .mockRejectedValueOnce(new LiveblocksStatusError(404))
      .mockRejectedValueOnce(new LiveblocksStatusError(409));
    expect(await run(client)).toBe("already");
    expect(warn).not.toHaveBeenCalled();
  });

  it("any other failure: not filled, not remembered (the next token tries again), never thrown", async () => {
    const client = fakeClient();
    client.initializeStorageDocument.mockRejectedValueOnce(new LiveblocksStatusError(500));
    expect(await run(client)).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
    client.getOrCreateRoom.mockRejectedValueOnce(new Error("network down"));
    client.initializeStorageDocument.mockRejectedValueOnce(new LiveblocksStatusError(404));
    expect(await run(client)).toBe("failed");
    expect(await run(client)).toBe("filled");
    expect(client.initializeStorageDocument).toHaveBeenCalledTimes(3);
  });

  it("a request that hangs is given up on, so the tab isn't kept waiting", async () => {
    const client = fakeClient();
    client.initializeStorageDocument.mockImplementationOnce(
      (...args: unknown[]) =>
        new Promise((_, reject) => {
          const { signal } = args[2] as { signal: AbortSignal };
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    const started = Date.now();
    expect(await run(client, ROOM, 50)).toBe("failed");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("each room on its own", async () => {
    const client = fakeClient();
    expect(await run(client, "mindmap:a")).toBe("filled");
    expect(await run(client, "mindmap:b")).toBe("filled");
    expect(client.initializeStorageDocument.mock.calls.map((c) => c[0])).toEqual(["mindmap:a", "mindmap:b"]);
  });
});
