import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import type { MindmapNode } from "@/types/mindmap";

// 3w-3, found by a two-browser probe against the real Liveblocks cloud: a share-link
// visitor who joined first was the room's saving tab. Once the owner turned their link
// off, every save they sent was refused — while the owner's tab, leaving saving to them,
// showed "Saved" for edits that never reached the database, and kept them unsaved even
// after the visitor left. Now the refused visitor's page is told (and reloads, leaving
// the room), and a tab that becomes the saving tab saves what it held back.

const makeNode = (id: string): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id } });
const pendingKey = (endpoint: string) => `mindmap:pending-save:${endpoint}`;
const ok = { ok: true, status: 200, json: async () => ({ updatedAt: "2026-12-21T00:00:00.000Z" }) } as Response;

let autosave: typeof import("@/store/autosave");
let useEditorStore: typeof import("@/store/editor-store").useEditorStore;
let collab: typeof import("@/lib/liveblocks/collab-state");
let stop: (() => void) | undefined;

beforeEach(async () => {
  vi.resetModules(); // the held-back mark lives in the module
  vi.useFakeTimers();
  localStorage.clear();
  autosave = await import("@/store/autosave");
  ({ useEditorStore } = await import("@/store/editor-store"));
  collab = await import("@/lib/liveblocks/collab-state");
  useEditorStore.getState().loadMindmap({ id: "m1", title: "ခရီး", nodes: [makeNode("root")], edges: [], updatedAt: "2026-12-20T00:00:00.000Z" });
  vi.stubGlobal("fetch", vi.fn(async () => ok));
});
afterEach(() => {
  stop?.();
  stop = undefined;
  collab.roomActiveRef.current = false;
  collab.isElectedSaverRef.current = () => true;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function edit() {
  useEditorStore.setState((s) => ({ dirty: true, revision: s.revision + 1 }));
}
async function settle() {
  await vi.advanceTimersByTimeAsync(900);
}

describe("handing saving over", () => {
  beforeEach(() => {
    stop = autosave.initAutosave("/api/mindmaps/m1");
    collab.roomActiveRef.current = true;
  });

  it("a tab that left an edit to the saving tab saves it once it becomes the saving tab", async () => {
    collab.isElectedSaverRef.current = () => false;
    edit();
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(useEditorStore.getState().saveStatus).toBe("saved");

    collab.isElectedSaverRef.current = () => true; // the saving tab left
    autosave.saveHeldBackEdits();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBe("PATCH");

    autosave.saveHeldBackEdits(); // nothing held back any more
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("nothing held back: becoming the saving tab saves nothing", async () => {
    autosave.saveHeldBackEdits();
    await settle();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("its own save carries what it held back", async () => {
    collab.isElectedSaverRef.current = () => false;
    edit();
    await settle();
    collab.isElectedSaverRef.current = () => true;
    edit();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    autosave.saveHeldBackEdits();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("a share-link visitor whose save is refused for access", () => {
  const shared = "/api/shared/tok";
  beforeEach(() => vi.useRealTimers()); // a save waits for an idle moment to draw its thumbnail

  async function saveGets(status: number, endpoint = shared) {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status, json: async () => ({}) } as Response);
    const heard = vi.fn();
    window.addEventListener("mindmap:access-lost", heard);
    edit();
    await autosave.forceSave(endpoint);
    window.removeEventListener("mindmap:access-lost", heard);
    return heard;
  }

  it.each([410, 404, 403])("%i (turned off or expired, gone, view-only now): the page is told; nothing kept to retry", async (status) => {
    const heard = await saveGets(status);
    expect(heard).toHaveBeenCalledTimes(1);
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toEqual({ status });
    expect(localStorage.getItem(pendingKey(shared))).toBeNull();
    expect(useEditorStore.getState().saveStatus).toBe("error");
  });

  it("a server error is not about access: kept to retry, page not told", async () => {
    const heard = await saveGets(500);
    expect(heard).not.toHaveBeenCalled();
    expect(localStorage.getItem(pendingKey(shared))).not.toBeNull();
  });

  it("the owner's own map answering 404 (deleted in another tab) is not this: kept, not told", async () => {
    const heard = await saveGets(404, "/api/mindmaps/m1");
    expect(heard).not.toHaveBeenCalled();
    expect(localStorage.getItem(pendingKey("/api/mindmaps/m1"))).not.toBeNull();
  });
});
