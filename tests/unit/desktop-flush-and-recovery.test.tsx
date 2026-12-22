import { createRequire } from "node:module";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

import { useEditorStore } from "@/store/editor-store";
import { flushNow, initAutosave } from "@/store/autosave";
import { roomActiveRef, isElectedSaverRef } from "@/lib/liveblocks/collab-state";
import { SectionBoundary } from "@/components/error/section-boundary";
import type { MindmapNode } from "@/types/mindmap";

const require = createRequire(import.meta.url);
const endpoint = "/api/mindmaps/m1";

function makeNode(id: string, label = id): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label } };
}

function okResponse() {
  return { ok: true, status: 200, json: async () => ({ updatedAt: "2024-01-02T00:00:00.000Z" }) } as Response;
}

function sentLabels(call: unknown[]) {
  const body = JSON.parse((call[1] as RequestInit).body as string);
  return (body.content.nodes as MindmapNode[]).map((n) => n.data.label);
}

describe("flushNow (desktop quit/close, 2a-2)", () => {
  let stopAutosave: () => void;
  let registered: (() => Promise<void>) | null;

  beforeEach(() => {
    localStorage.clear();
    registered = null;
    window.mindmapDesktop = {
      setFlushHandler: (h) => {
        registered = h;
      },
      onServerStatus: () => () => {},
    };
    useEditorStore.getState().loadMindmap({
      id: "m1",
      title: "Test",
      nodes: [makeNode("root", "Root")],
      edges: [],
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
    roomActiveRef.current = false;
    isElectedSaverRef.current = () => true;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse()));
    stopAutosave = initAutosave(endpoint);
  });

  afterEach(() => {
    stopAutosave();
    delete window.mindmapDesktop;
    vi.unstubAllGlobals();
    cleanup();
  });

  it("registers with the desktop bridge while a map is open, and unregisters after", () => {
    expect(registered).toBe(flushNow);
    stopAutosave();
    expect(registered).toBeNull();
    stopAutosave = initAutosave(endpoint);
  });

  it("saves an unsaved edit right away and resolves once it's on the server", async () => {
    useEditorStore.getState().updateNodeLabel("root", "Edited just before quitting");
    await flushNow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sentLabels(vi.mocked(fetch).mock.calls[0])).toEqual(["Edited just before quitting"]);
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("nothing unsaved → no request", async () => {
    await flushNow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("waits for a save already in flight, then saves what changed during it", async () => {
    let releaseFirst!: () => void;
    vi.mocked(fetch)
      .mockImplementationOnce(() => new Promise((r) => (releaseFirst = () => r(okResponse()))))
      .mockResolvedValueOnce(okResponse());

    useEditorStore.getState().updateNodeLabel("root", "First");
    const inFlight = (await import("@/store/autosave")).forceSave(endpoint);
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe("saving"));
    useEditorStore.getState().updateNodeLabel("root", "Second, typed during the save");

    let done = false;
    const flushed = flushNow().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false); // still waiting for the first save

    releaseFirst();
    await inFlight;
    await flushed;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sentLabels(vi.mocked(fetch).mock.calls[1])).toEqual(["Second, typed during the save"]);
  });

  it("commits a label still being typed (blurs the editor) before saving", async () => {
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    editor.tabIndex = 0;
    editor.addEventListener("blur", () => useEditorStore.getState().updateNodeLabel("root", "Half-typed idea"));
    document.body.appendChild(editor);
    editor.focus();
    // jsdom doesn't implement isContentEditable.
    Object.defineProperty(editor, "isContentEditable", { value: true });

    await flushNow();
    expect(sentLabels(vi.mocked(fetch).mock.calls[0])).toEqual(["Half-typed idea"]);
    editor.remove();
  });
});

describe("electron/preload.js bridge", () => {
  type Listener = (event: unknown, ...args: unknown[]) => unknown;
  function loadPreload() {
    const listeners = new Map<string, Listener>();
    const sent: unknown[][] = [];
    let api: { setFlushHandler: (h: unknown) => void; onServerStatus: (l: (s: string) => void) => () => void } | undefined;
    const fakeElectron = {
      ipcRenderer: {
        on: (channel: string, l: Listener) => listeners.set(channel, l),
        removeListener: (channel: string) => listeners.delete(channel),
        send: (...args: unknown[]) => sent.push(args),
      },
      contextBridge: { exposeInMainWorld: (_name: string, value: typeof api) => (api = value) },
    };
    const Module = require("node:module") as { _load: (...a: unknown[]) => unknown };
    const original = Module._load;
    Module._load = function (request: unknown, ...rest: unknown[]) {
      if (request === "electron") return fakeElectron;
      return original.call(this, request, ...rest);
    };
    try {
      const resolved = require.resolve("../../electron/preload.js");
      delete require.cache[resolved];
      require(resolved);
    } finally {
      Module._load = original;
    }
    return { listeners, sent, api: api! };
  }

  it("always answers a flush request: with a handler (awaited), without one, and when it fails", async () => {
    const { listeners, sent, api } = loadPreload();
    const flush = listeners.get("desktop:flush")!;

    await flush({}, "no-handler");
    expect(sent.pop()).toEqual(["desktop:flushed", "no-handler"]);

    let finished = false;
    api.setFlushHandler(async () => {
      await new Promise((r) => setTimeout(r, 10));
      finished = true;
    });
    await flush({}, "with-handler");
    expect(finished).toBe(true);
    expect(sent.pop()).toEqual(["desktop:flushed", "with-handler"]);

    api.setFlushHandler(async () => {
      throw new Error("offline");
    });
    await flush({}, "failing");
    expect(sent.pop()).toEqual(["desktop:flushed", "failing"]);
  });

  it("passes server status to listeners and unsubscribes", () => {
    const { listeners, api } = loadPreload();
    const seen: string[] = [];
    const off = api.onServerStatus((s) => seen.push(s));
    listeners.get("desktop:server-status")!({}, "restarting");
    expect(seen).toEqual(["restarting"]);
    off();
    expect(listeners.has("desktop:server-status")).toBe(false);
  });
});

describe("allowAgain (crash-loop guard)", () => {
  const { allowAgain } = require("../../electron/desktop-utils.js") as {
    allowAgain: (times: number[], now: number, windowMs: number, max: number) => { allowed: boolean; times: number[] };
  };

  it("allows up to max inside the window, then refuses until old ones age out", () => {
    let times: number[] = [];
    for (const t of [0, 10, 20]) {
      const r = allowAgain(times, t, 60_000, 3);
      expect(r.allowed).toBe(true);
      times = r.times;
    }
    expect(allowAgain(times, 30, 60_000, 3).allowed).toBe(false);
    expect(allowAgain(times, 60_001, 60_000, 3)).toEqual({ allowed: true, times: [10, 20, 60_001] });
  });
});

describe("SectionBoundary", () => {
  afterEach(cleanup);

  function Boom({ fail }: { fail: { current: boolean } }) {
    if (fail.current) throw new Error("render failed");
    return <p>Canvas is back</p>;
  }

  it("contains a crash to its section, and Try again re-mounts it", () => {
    const fail = { current: true };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <div>
        <header>Header still here</header>
        <SectionBoundary name="The canvas">
          <Boom fail={fail} />
        </SectionBoundary>
      </div>,
    );
    expect(screen.getByRole("alert").textContent).toContain("The canvas hit a problem");
    expect(screen.getByText("Header still here")).toBeTruthy();

    fail.current = false;
    act(() => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(screen.getByText("Canvas is back")).toBeTruthy();
    spy.mockRestore();
  });

  it("offers Close for overlays", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onDismiss = vi.fn();
    render(
      <SectionBoundary name="The presentation" onDismiss={onDismiss}>
        <Boom fail={{ current: true }} />
      </SectionBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("DesktopServerStatus", () => {
  afterEach(() => {
    delete window.mindmapDesktop;
    cleanup();
  });

  it("says Reconnecting…, then retries the save once the server is back", async () => {
    vi.resetModules();
    const retrySave = vi.fn().mockResolvedValue(undefined);
    vi.doMock("@/store/autosave", () => ({ retrySave }));
    const toast = { loading: vi.fn(), success: vi.fn(), error: vi.fn() };
    vi.doMock("sonner", () => ({ toast }));
    let listener: ((s: "restarting" | "ready" | "failed") => void) | undefined;
    window.mindmapDesktop = {
      setFlushHandler: () => {},
      onServerStatus: (l) => {
        listener = l;
        return () => (listener = undefined);
      },
    };
    const { DesktopServerStatus } = await import("@/components/editor/desktop-server-status");
    const { unmount } = render(<DesktopServerStatus />);
    listener!("restarting");
    expect(toast.loading).toHaveBeenCalledWith("Reconnecting…", expect.anything());
    listener!("ready");
    expect(retrySave).toHaveBeenCalledTimes(1);
    unmount();
    expect(listener).toBeUndefined();
    vi.doUnmock("@/store/autosave");
    vi.doUnmock("sonner");
  });
});

describe("edited dot (macOS close button, 2b-17)", () => {
  let stopAutosave: (() => void) | null;
  const edited = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    edited.mockClear();
    window.mindmapDesktop = {
      setFlushHandler: () => {},
      onServerStatus: () => () => {},
      setDocumentEdited: edited,
    };
    useEditorStore.getState().loadMindmap({
      id: "m1",
      title: "Test",
      nodes: [makeNode("root", "Root")],
      edges: [],
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
    roomActiveRef.current = false;
    isElectedSaverRef.current = () => true;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse()));
    stopAutosave = initAutosave(endpoint);
  });

  afterEach(() => {
    stopAutosave?.();
    delete window.mindmapDesktop;
    vi.unstubAllGlobals();
  });

  const last = () => edited.mock.calls.at(-1)?.[0];

  it("clear when the map opens; on with an edit; off once it's saved", async () => {
    expect(edited.mock.calls).toEqual([[false]]);
    useEditorStore.getState().updateNodeLabel("root", "ပြင်ပြီး edited");
    expect(last()).toBe(true);
    await flushNow();
    expect(last()).toBe(false);
    // Told only when it changes, not on every keystroke.
    expect(edited.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("stays on while the save is on its way, and if it fails", async () => {
    let answer!: (r: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((r) => (answer = r)));
    useEditorStore.getState().updateNodeLabel("root", "Edited");
    const saving = flushNow();
    await vi.waitFor(() => expect(useEditorStore.getState().saveStatus).toBe("saving"));
    expect(last()).toBe(true);
    answer({ ok: false, status: 500, json: async () => ({}) } as Response);
    await saving.catch(() => {});
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(last()).toBe(true);
  });

  it("cleared when the map closes", () => {
    useEditorStore.getState().updateNodeLabel("root", "Edited");
    expect(last()).toBe(true);
    stopAutosave!();
    stopAutosave = null;
    expect(last()).toBe(false);
  });

  it("an older desktop build without it: no error", () => {
    stopAutosave!();
    window.mindmapDesktop = { setFlushHandler: () => {}, onServerStatus: () => () => {} };
    stopAutosave = initAutosave(endpoint);
    expect(() => useEditorStore.getState().updateNodeLabel("root", "Edited")).not.toThrow();
  });
});
