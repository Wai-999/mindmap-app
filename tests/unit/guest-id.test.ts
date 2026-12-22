import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 3w-4: each browser keeps one id for itself, so a share-link visitor is the same guest
// (same name, same colour) each visit — and two visitors on one link are two people.

let mod: typeof import("@/lib/liveblocks/guest-id");
beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  mod = await import("@/lib/liveblocks/guest-id");
});
afterEach(() => vi.restoreAllMocks());

describe("guestId", () => {
  it("made once, kept by the browser", () => {
    const id = mod.guestId();
    expect(id).toMatch(mod.GUEST_ID_PATTERN);
    expect(localStorage.getItem("mindmap:guest-id")).toBe(id);
    expect(mod.guestId()).toBe(id);
  });

  it("two browsers, two ids", async () => {
    const first = mod.guestId();
    localStorage.clear();
    vi.resetModules();
    const other = await import("@/lib/liveblocks/guest-id");
    expect(other.guestId()).not.toBe(first);
  });

  it("an id already kept is used; a damaged one is replaced", async () => {
    localStorage.setItem("mindmap:guest-id", "kept_ID-123");
    expect(mod.guestId()).toBe("kept_ID-123");
    localStorage.setItem("mindmap:guest-id", "<script>");
    const fresh = mod.guestId();
    expect(fresh).toMatch(mod.GUEST_ID_PATTERN);
    expect(localStorage.getItem("mindmap:guest-id")).toBe(fresh);
  });

  it("storage blocked: one id for the life of the tab", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const id = mod.guestId();
    expect(id).toMatch(mod.GUEST_ID_PATTERN);
    expect(mod.guestId()).toBe(id);
  });

  it("only letters, digits, - and _ (it ends up in a room id)", () => {
    for (const bad of ["short", "has space here", "a/b/c/d/e/f", "x".repeat(65)]) expect(mod.GUEST_ID_PATTERN.test(bad)).toBe(false);
  });
});

describe("visitorName", () => {
  it("'Guest' and a number — the same each visit from this browser", async () => {
    const name = mod.visitorName();
    expect(name).toMatch(/^Guest [1-9]\d\d$/);
    vi.resetModules();
    const again = await import("@/lib/liveblocks/guest-id");
    expect(again.visitorName()).toBe(name); // kept in the browser, not the module
  });
});

describe("roomSignInBody", () => {
  it("an owner sends the room; a visitor also their link and which browser", async () => {
    const { roomSignInBody } = await import("@/store/liveblocks-store");
    expect(roomSignInBody("mindmap:m1", null)).toEqual({ room: "mindmap:m1" });
    const guest = mod.guestId();
    expect(roomSignInBody("mindmap:m1", "tok")).toEqual({ room: "mindmap:m1", token: "tok", guest });
  });
});
