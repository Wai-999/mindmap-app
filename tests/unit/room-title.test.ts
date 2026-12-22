// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { setRoomTitle } from "@/lib/liveblocks/room-title";

// A rename made outside the editor (the dashboard) reaches the map's room, so the next
// tab to open it doesn't take the room's older title and save it back.

function fakeRoom(initial: Record<string, unknown> | null) {
  const data = initial ? { ...initial } : null;
  const sets: [string, unknown][] = [];
  const client = {
    mutateStorage: vi.fn(async (_roomId: string, callback: (ctx: { root: unknown }) => unknown, opts?: { signal?: AbortSignal }) => {
      if (!data) throw Object.assign(new Error("not found"), { status: 404 });
      expect(opts?.signal).toBeInstanceOf(AbortSignal);
      await callback({
        root: {
          get: (key: string) => data[key],
          set: (key: string, value: unknown) => {
            sets.push([key, value]);
            data[key] = value;
          },
        },
      });
    }),
  };
  return { client, data, sets };
}

describe("setRoomTitle", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it("a room holding the map gets the new title", async () => {
    const { client, data, sets } = fakeRoom({ nodes: [], edges: [], title: "Old" });
    expect(await setRoomTitle(client as never, "mindmap:m1", "ခရီးစဉ် Trip")).toBe("set");
    expect(client.mutateStorage.mock.calls[0][0]).toBe("mindmap:m1");
    expect(data!.title).toBe("ခရီးစဉ် Trip");
    expect(sets).toEqual([["title", "ခရီးစဉ် Trip"]]);
  });

  it("an older room without a title yet gets one", async () => {
    const { client, data } = fakeRoom({ nodes: [], edges: [] });
    expect(await setRoomTitle(client as never, "mindmap:m1", "New")).toBe("set");
    expect(data!.title).toBe("New");
  });

  it("the same title: nothing written", async () => {
    const { client, sets } = fakeRoom({ nodes: [], edges: [], title: "Same" });
    expect(await setRoomTitle(client as never, "mindmap:m1", "Same")).toBe("set");
    expect(sets).toEqual([]);
  });

  it("an empty room is left empty — filling it stays with the token route", async () => {
    const { client, data, sets } = fakeRoom({});
    expect(await setRoomTitle(client as never, "mindmap:m1", "New")).toBe("no-room");
    expect(sets).toEqual([]);
    expect(data).toEqual({});
  });

  it("no room at all (never opened live): nothing to do, no warning", async () => {
    const { client } = fakeRoom(null);
    expect(await setRoomTitle(client as never, "mindmap:m1", "New")).toBe("no-room");
    expect(warn).not.toHaveBeenCalled();
  });

  it("any other failure is reported, never thrown", async () => {
    const client = { mutateStorage: vi.fn(async () => Promise.reject(Object.assign(new Error("down"), { status: 503 }))) };
    expect(await setRoomTitle(client as never, "mindmap:m1", "New")).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
