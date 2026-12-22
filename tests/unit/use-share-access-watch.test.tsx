import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

// 3w-3: a share-link visitor's open tab follows its link — turned off, changed or run
// out, the page reloads into what the link allows now (which also leaves the live room).

const toastFn = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: toastFn }));

const { useShareAccessWatch, reloadPage } = await import("@/components/shared-view/use-share-access-watch");

let answer: { ok: boolean; status: number; permission?: string } | "offline";
const fetchMock = vi.fn(async (...args: unknown[]) => {
  void args;
  if (answer === "offline") throw new TypeError("Failed to fetch");
  const a = answer;
  return { ok: a.ok, status: a.status, json: async () => ({ permission: a.permission }) };
});
const reload = vi.fn();
const NOW = new Date("2026-12-21T12:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
  answer = { ok: true, status: 200, permission: "EDIT" };
  fetchMock.mockClear();
  reload.mockClear();
  toastFn.mockClear();
  sessionStorage.clear();
  reloadPage.current = reload;
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const watch = (permission: "VIEW" | "EDIT" = "EDIT", expiresAt: string | null = null) =>
  renderHook(() => useShareAccessWatch("tok", permission, expiresAt));
async function linksChanged() {
  await act(async () => void window.dispatchEvent(new Event("mindmap:share-links-changed")));
}

describe("useShareAccessWatch", () => {
  it("the room says links changed: asks about this link — unchanged, nothing happens", async () => {
    watch();
    await linksChanged();
    expect(fetchMock).toHaveBeenCalledWith("/api/shared/tok/access", { cache: "no-store" });
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    ["turned off or expired", { ok: false, status: 410 }],
    ["gone", { ok: false, status: 404 }],
    ["made view-only", { ok: true, status: 200, permission: "VIEW" }],
  ])("%s: the page reloads", async (_why, a) => {
    answer = a;
    watch("EDIT");
    await linksChanged();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a view-only visitor whose link now allows editing reloads too", async () => {
    watch("VIEW");
    await linksChanged();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("no answer (busy, a server error, offline): nothing happens", async () => {
    watch();
    for (const a of [{ ok: false, status: 429 }, { ok: false, status: 500 }, "offline" as const]) {
      answer = a;
      await linksChanged();
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(reload).not.toHaveBeenCalled();
  });

  it("a save the server refused for access: reloads without asking", async () => {
    watch();
    await act(async () => void window.dispatchEvent(new CustomEvent("mindmap:access-lost", { detail: { status: 410 } })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("asks when the link's time is up", async () => {
    answer = { ok: false, status: 410 };
    watch("EDIT", new Date(NOW + 60_000).toISOString());
    await act(async () => void vi.advanceTimersByTime(59_000));
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(2_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("an expiry further off than a timer can wait isn't asked about early", async () => {
    watch("EDIT", new Date(NOW + 30 * 86_400_000).toISOString());
    await act(async () => void vi.advanceTimersByTime(1_000));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks on coming back to the tab, not on leaving it", async () => {
    watch();
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(fetchMock).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it("never a reload loop: a second change within seconds asks instead", async () => {
    answer = { ok: false, status: 410 };
    watch();
    await linksChanged();
    await linksChanged();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(toastFn).toHaveBeenCalledTimes(1);
    const options = toastFn.mock.calls[0][1] as { action: { label: string; onClick: () => void } };
    expect(options.action.label).toBe("Reload");
    options.action.onClick();
    expect(reload).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW + 11_000);
    await linksChanged();
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("after the page leaves the map, nothing is listened for", async () => {
    answer = { ok: false, status: 410 };
    const view = watch("EDIT", new Date(NOW + 60_000).toISOString());
    view.unmount();
    await linksChanged();
    await act(async () => void window.dispatchEvent(new Event("mindmap:access-lost")));
    await act(async () => void vi.advanceTimersByTime(120_000));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
