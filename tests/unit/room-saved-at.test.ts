import { describe, it, expect } from "vitest";

import { roomIsBehind } from "@/lib/liveblocks/room-saved-at";

// 3w-1b: the room's copy is older than the saved map only when both sides are known.
describe("roomIsBehind", () => {
  it("older than the saved copy: behind", () => {
    expect(roomIsBehind("2026-12-20T09:00:00.000Z", "2026-12-21T00:00:00.000Z")).toBe(true);
    expect(roomIsBehind("2026-12-21T00:00:00.000Z", "2026-12-21T00:00:00.001Z")).toBe(true);
  });

  it("the same copy, or newer: not behind", () => {
    expect(roomIsBehind("2026-12-21T00:00:00.000Z", "2026-12-21T00:00:00.000Z")).toBe(false);
    expect(roomIsBehind("2026-12-21T05:00:00.000Z", "2026-12-21T00:00:00.000Z")).toBe(false);
  });

  it("compared as times, not as text", () => {
    expect(roomIsBehind("2026-12-21T07:00:00+07:00", "2026-12-21T00:00:00.000Z")).toBe(false); // the same moment
    expect(roomIsBehind("2026-12-21T06:59:59+07:00", "2026-12-21T00:00:00.000Z")).toBe(true);
  });

  it("unknown on either side (a room from before the stamp): not behind", () => {
    for (const [room, saved] of [[null, "2026-12-21T00:00:00.000Z"], [undefined, "x"], ["2026-12-21T00:00:00.000Z", null], ["not a date", "2026-12-21T00:00:00.000Z"], ["2026-12-21T00:00:00.000Z", "soon"]] as const) {
      expect(roomIsBehind(room, saved)).toBe(false);
    }
  });
});
