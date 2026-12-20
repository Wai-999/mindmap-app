import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { useEditorStore } from "@/store/editor-store";
import { forceSave, initAutosave } from "@/store/autosave";
import { roomActiveRef, isElectedSaverRef } from "@/lib/liveblocks/collab-state";
import type { MindmapNode } from "@/types/mindmap";

vi.mock("@/lib/mindmap/capture-thumbnail", () => ({ captureThumbnail: async () => null }));

const endpoint = "/api/mindmaps/m1";
const pendingKey = `mindmap:pending-save:${endpoint}`;
const T1 = "2024-01-01T00:00:00.000Z";
const T2 = "2024-01-02T00:00:00.000Z";
const T3 = "2024-01-03T00:00:00.000Z";

// Unique ids per test: autosave remembers what it recently sent (module state), so
// tests must not accidentally share content.
let seq = 0;
function makeNode(label: string, extra: Partial<MindmapNode> = {}): MindmapNode {
  seq += 1;
  return { id: `n${seq}`, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label }, ...extra };
}

function loadDirtyMap(nodes: MindmapNode[] = [makeNode("root")]) {
  useEditorStore.getState().loadMindmap({ id: "m1", title: "Test", nodes, edges: [], updatedAt: T1 });
  useEditorStore.setState({ dirty: true, revision: 1 });
  return nodes;
}

const ok = (updatedAt: string) => ({ ok: true, status: 200, json: async () => ({ updatedAt }) }) as Response;
const conflict = (content: unknown, updatedAt: string) =>
  ({ ok: false, status: 409, json: async () => ({ content, updatedAt }) }) as Response;
const status = (code: number) => ({ ok: false, status: code, json: async () => ({}) }) as Response;

function sentBody(callIndex: number) {
  const init = vi.mocked(fetch).mock.calls[callIndex][1] as RequestInit;
  return JSON.parse(init.body as string);
}

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

let online = true;

beforeEach(() => {
  localStorage.clear();
  online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  roomActiveRef.current = false;
  isElectedSaverRef.current = () => true;
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => {
    cb();
    return 1;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  roomActiveRef.current = false;
  isElectedSaverRef.current = () => true;
  localStorage.clear();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
});

describe("save pipeline trust", () => {
  it("queues the save before sending, so a tab that dies mid-request loses nothing", () => {
    loadDirtyMap();
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}));

    void forceSave(endpoint);

    expect(localStorage.getItem(pendingKey)).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(pendingKey)!).clientUpdatedAt).toBe(T1);
  });

  it("a 409 inside a live room retries once instead of leaving autosave stuck on 'saving'", async () => {
    roomActiveRef.current = true;
    loadDirtyMap();
    vi.mocked(fetch)
      .mockResolvedValueOnce(conflict({ nodes: [makeNode("someone else")], edges: [] }, T2))
      .mockResolvedValueOnce(ok(T3));

    await forceSave(endpoint);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sentBody(1).clientUpdatedAt).toBe(T2);
    expect(useEditorStore.getState().saveStatus).toBe("saved");
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("a 409 holding exactly what this tab sent (response lost) is adopted silently — no conflict", async () => {
    // Client nodes carry React Flow runtime fields the server strips before storing.
    const label = "My own edit";
    loadDirtyMap([makeNode(label, { selected: true, measured: { width: 120, height: 40 } })]);
    const [clientNode] = useEditorStore.getState().nodes;
    const serverCopy = {
      nodes: [{ id: clientNode.id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label } }],
      edges: [],
    };
    const onConflict = vi.fn();
    window.addEventListener("mindmap:conflict", onConflict);

    vi.mocked(fetch).mockRejectedValueOnce(new Error("connection reset")); // landed, reply lost
    await forceSave(endpoint);
    vi.mocked(fetch).mockResolvedValueOnce(conflict(serverCopy, T2));
    await forceSave(endpoint);

    window.removeEventListener("mindmap:conflict", onConflict);
    expect(onConflict).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(useEditorStore.getState().saveStatus).toBe("saved");
    expect(useEditorStore.getState().lastSyncedUpdatedAt).toBe(T2);
    expect(localStorage.getItem(pendingKey)).toBeNull();
  });

  it("a 409 with someone else's content still reports the conflict", async () => {
    loadDirtyMap();
    const onConflict = vi.fn();
    window.addEventListener("mindmap:conflict", onConflict);
    vi.mocked(fetch).mockResolvedValueOnce(conflict({ nodes: [makeNode("edited in another tab")], edges: [] }, T2));

    await forceSave(endpoint);

    window.removeEventListener("mindmap:conflict", onConflict);
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(useEditorStore.getState().saveStatus).toBe("error");
  });

  it("an edit made while a save is in flight is saved at debounce speed, not after the 10 s fallback", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    loadDirtyMap();
    useEditorStore.setState({ dirty: false, revision: 0 });
    let finishFirst: (res: Response) => void = () => {};
    vi.mocked(fetch)
      .mockReturnValueOnce(new Promise<Response>((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce(ok(T3));
    const cleanup = initAutosave(endpoint);

    useEditorStore.setState({ dirty: true, revision: 1 });
    await vi.advanceTimersByTimeAsync(800);
    expect(fetch).toHaveBeenCalledTimes(1);

    useEditorStore.setState({ revision: 2 }); // typed more while the save is in flight
    await vi.advanceTimersByTimeAsync(800); // its debounce fires mid-save and is turned away
    finishFirst(ok(T2));
    await vi.advanceTimersByTimeAsync(900);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sentBody(1).clientUpdatedAt).toBe(T2);
    cleanup();
  });

  it("a 413 stops retrying until the next edit, keeps the queued copy, and raises a notice", async () => {
    loadDirtyMap();
    const onBlocked = vi.fn();
    window.addEventListener("mindmap:save-blocked", onBlocked);
    vi.mocked(fetch).mockResolvedValue(status(413));

    await forceSave(endpoint);
    expect(useEditorStore.getState().saveStatus).toBe("blocked");
    expect(onBlocked.mock.calls[0][0].detail).toEqual({ status: 413 });
    expect(localStorage.getItem(pendingKey)).not.toBeNull();

    await forceSave(endpoint);
    expect(fetch).toHaveBeenCalledTimes(1); // no retry of identical content

    useEditorStore.setState({ revision: 2 });
    await forceSave(endpoint);
    expect(fetch).toHaveBeenCalledTimes(2); // the next edit tries again
    window.removeEventListener("mindmap:save-blocked", onBlocked);
  });

  it("offline: shows Offline, queues without sending, and syncs as soon as the network returns", async () => {
    online = false;
    loadDirtyMap();
    const cleanup = initAutosave(endpoint);
    expect(useEditorStore.getState().saveStatus).toBe("offline");

    await forceSave(endpoint);
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem(pendingKey)).not.toBeNull();

    vi.mocked(fetch).mockResolvedValue(ok(T2));
    online = true;
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe("saved"));
    expect(fetch).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("a failed request while the network is down reads as Offline, not 'Save failed'", async () => {
    loadDirtyMap();
    vi.mocked(fetch).mockImplementationOnce(async () => {
      online = false;
      throw new TypeError("Failed to fetch");
    });
    await forceSave(endpoint);
    expect(useEditorStore.getState().saveStatus).toBe("offline");
  });

  it("switching apps saves with a normal request (never a beacon); becoming visible sends nothing", async () => {
    loadDirtyMap();
    const sendBeacon = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: sendBeacon });
    vi.mocked(fetch).mockResolvedValue(ok(T2));
    const cleanup = initAutosave(endpoint);

    setVisibility("visible");
    expect(fetch).not.toHaveBeenCalled();

    setVisibility("hidden");
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe("saved"));
    expect((vi.mocked(fetch).mock.calls[0][1] as RequestInit).method).toBe("PATCH");
    expect(sendBeacon).not.toHaveBeenCalled();
    cleanup();
    delete (navigator as { sendBeacon?: unknown }).sendBeacon;
  });

  it("pagehide and beforeunload for one unload send a single beacon", () => {
    loadDirtyMap();
    const sendBeacon = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: sendBeacon });
    const cleanup = initAutosave(endpoint);

    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("beforeunload"));

    expect(sendBeacon).toHaveBeenCalledTimes(1);
    cleanup();
    delete (navigator as { sendBeacon?: unknown }).sendBeacon;
  });

  it("large saves skip keepalive (Chromium rejects keepalive bodies over 64 KiB); small ones keep it", async () => {
    vi.mocked(fetch).mockResolvedValue(ok(T2));

    loadDirtyMap([makeNode("small")]);
    await forceSave(endpoint);
    loadDirtyMap([makeNode("ငွေကြေးမူဝါဒ ".repeat(3000))]); // ~100 KB of UTF-8
    await forceSave(endpoint);

    const calls = vi.mocked(fetch).mock.calls.map((c) => (c[1] as RequestInit).keepalive);
    expect(calls).toEqual([true, false]);
  });
});
