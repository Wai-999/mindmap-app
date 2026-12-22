import { describe, it, expect, vi, afterEach } from "vitest";

import { announceShareLinksChanged, isShareLinksChanged, SHARE_LINKS_CHANGED } from "@/lib/liveblocks/share-links-changed";

// 3w-3: the server tells a map's live room when its share links change.
describe("announceShareLinksChanged", () => {
  afterEach(() => vi.restoreAllMocks());
  const client = (impl: (...a: unknown[]) => Promise<void>) => ({ broadcastEvent: vi.fn(impl) });

  it("tells the room, with a time limit", async () => {
    const c = client(async () => {});
    expect(await announceShareLinksChanged(c, "mindmap:m1")).toBe("sent");
    const [room, message, options] = c.broadcastEvent.mock.calls[0] as [string, unknown, { signal: AbortSignal }];
    expect([room, message]).toEqual(["mindmap:m1", { type: SHARE_LINKS_CHANGED }]);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(isShareLinksChanged(message)).toBe(true);
  });

  it("nobody has the map open (no room): fine", async () => {
    const c = client(async () => Promise.reject(Object.assign(new Error("Not found"), { status: 404 })));
    expect(await announceShareLinksChanged(c, "mindmap:m1")).toBe("no-room");
  });

  it("Liveblocks unreachable or slow: never throws, says so in the log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = client(async () => Promise.reject(new Error("network")));
    expect(await announceShareLinksChanged(c, "mindmap:m1")).toBe("failed");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("isShareLinksChanged", () => {
  it("only that event", () => {
    expect(isShareLinksChanged({ type: "share-links-changed" })).toBe(true);
    for (const e of [null, "share-links-changed", {}, { type: "other" }, 7]) expect(isShareLinksChanged(e)).toBe(false);
  });
});
