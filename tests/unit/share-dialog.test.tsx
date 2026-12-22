import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ShareDialog } from "@/components/editor/share/share-dialog";
import type { ShareLinkSummary } from "@/types/share";

// 3w-3: the Share dialog says when it couldn't load or change a link, lets you pick
// how long a new link works, shows each link's whole address, changes what a link
// allows in place, and turns a link off softly (with Undo).

const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));

beforeAll(() => {
  // Radix Select uses these; jsdom lacks them.
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
});

const link = (id: string, over: Partial<ShareLinkSummary> = {}): ShareLinkSummary => ({
  id,
  token: `tok-${id}`,
  permission: "VIEW",
  expiresAt: null,
  createdAt: `2026-12-2${id.length}T00:00:00.000Z`,
  ...over,
});

type Reply = { ok: boolean; status?: number; body?: unknown; offline?: true };
let replies: Record<string, Reply[]> = {};
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const key = `${init?.method ?? "GET"} ${url}`;
  const r = replies[key]?.shift() ?? { ok: true, body: {} };
  if (r.offline) throw new TypeError("Failed to fetch");
  return { ok: r.ok, status: r.status ?? (r.ok ? 200 : 500), json: async () => r.body };
});
const calls = (method: string) =>
  fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") === method).map(([url, init]) => [url, init?.body ? JSON.parse(String(init.body)) : undefined]);

async function flush() {
  for (let i = 0; i < 6; i++) await act(async () => {});
}
async function openDialog() {
  render(<ShareDialog mindmapId="m1" />);
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  await flush();
}
async function pick(trigger: HTMLElement, option: string) {
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  await flush();
  fireEvent.click(screen.getByRole("option", { name: option }));
  await flush();
}
const rows = () => screen.queryAllByTestId("share-link-row");

beforeEach(() => {
  replies = {};
  fetchMock.mockClear();
  toastFn.mockClear();
  toastFn.error.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ShareDialog", () => {
  it("couldn't load the links: says so, and Retry loads them", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: false, status: 500 }, { ok: true, body: [link("a")] }];
    await openDialog();
    expect(screen.getByRole("alert").textContent).toContain("Couldn’t load");
    expect(rows()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await flush();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("each link shows its whole address", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    await openDialog();
    expect((screen.getByTestId("share-link-url") as HTMLInputElement).value).toBe(`${window.location.origin}/shared/tok-a`);
  });

  it("a new link: what it allows and how long it works go with it", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [] }];
    replies["POST /api/mindmaps/m1/share"] = [
      { ok: true, body: link("new", { permission: "EDIT", expiresAt: "2099-01-01T00:00:00.000Z" }) },
      { ok: true, body: link("nw2") },
    ];
    await openDialog();
    await pick(screen.getByRole("combobox", { name: "What the new link allows" }), "Can edit");
    await pick(screen.getByRole("combobox", { name: "When the new link stops working" }), "Expires in 7 days");
    fireEvent.click(screen.getByRole("button", { name: "Create link" }));
    await flush();
    expect(calls("POST")).toEqual([["/api/mindmaps/m1/share", { permission: "EDIT", expiresInDays: 7 }]]);
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText(/^Expires /)).toBeTruthy();
    await pick(screen.getByRole("combobox", { name: "When the new link stops working" }), "Never expires");
    fireEvent.click(screen.getByRole("button", { name: "Create link" }));
    await flush();
    expect(calls("POST")[1][1]).toEqual({ permission: "EDIT" }); // no expiry sent
  });

  it("making a link failed: says so, nothing added", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [] }];
    replies["POST /api/mindmaps/m1/share"] = [{ ok: false, status: 429 }];
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Create link" }));
    await flush();
    expect(toastFn.error).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(0);
  });

  it("what a link allows changes in place — and goes back, with a word, if the server refuses", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    replies["PATCH /api/mindmaps/m1/share/a"] = [{ ok: true }, { ok: false, status: 500 }];
    await openDialog();
    const rowSelect = () => within(rows()[0]).getByRole("combobox", { name: "What this link allows" });
    await pick(rowSelect(), "Can edit");
    expect(calls("PATCH")).toEqual([["/api/mindmaps/m1/share/a", { permission: "EDIT" }]]);
    expect(rowSelect().textContent).toBe("Can edit");
    await pick(rowSelect(), "Can view");
    expect(calls("PATCH")[1][1]).toEqual({ permission: "VIEW" });
    expect(rowSelect().textContent).toBe("Can edit");
    expect(toastFn.error).toHaveBeenCalledTimes(1);
  });

  it("turning a link off: soft on the server, and its row stays — with Undo, which turns it back on", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a"), link("bb")] }];
    await openDialog();
    fireEvent.click(within(rows()[0]).getByRole("button", { name: "Turn off link" }));
    await flush();
    expect(calls("PATCH")).toEqual([["/api/mindmaps/m1/share/a", { revoke: true }]]);
    expect(calls("DELETE")).toEqual([]);
    expect(rows()).toHaveLength(1);
    const off = screen.getByTestId("share-link-off");
    expect(off.textContent).toContain("Link turned off");
    expect(toastFn).not.toHaveBeenCalled(); // a toast's button couldn't be pressed behind the dialog
    fireEvent.click(within(off).getByRole("button", { name: "Undo" }));
    await flush();
    expect(calls("PATCH")[1]).toEqual(["/api/mindmaps/m1/share/a", { revoke: false }]);
    expect(screen.queryByTestId("share-link-off")).toBeNull();
    expect(rows().map((r) => (within(r).getByTestId("share-link-url") as HTMLInputElement).value.endsWith("/tok-a"))).toEqual([true, false]);
  });

  it("turning a link back on failed: it stays off, with a word", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    replies["PATCH /api/mindmaps/m1/share/a"] = [{ ok: true }, { ok: false, status: 500 }];
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await flush();
    expect(screen.getByTestId("share-link-off")).toBeTruthy();
    expect(rows()).toHaveLength(0);
    expect(toastFn.error).toHaveBeenCalledTimes(1);
  });

  it("closing and opening again lists only working links", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }, { ok: true, body: [] }];
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));
    await flush();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await flush();
    expect(screen.queryByTestId("share-link-off")).toBeNull();
    expect(screen.getByText("No active share links yet.")).toBeTruthy();
  });

  it("turning a link off failed: it stays, with a word", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    replies["PATCH /api/mindmaps/m1/share/a"] = [{ ok: false, status: 500 }];
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));
    await flush();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByTestId("share-link-off")).toBeNull();
    expect(toastFn.error).toHaveBeenCalledTimes(1);
  });

  it("offline while changing a link: put back, with a word — never taken as done", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    replies["PATCH /api/mindmaps/m1/share/a"] = [{ ok: false, offline: true }, { ok: false, offline: true }];
    await openDialog();
    await pick(within(rows()[0]).getByRole("combobox", { name: "What this link allows" }), "Can edit");
    expect(within(rows()[0]).getByRole("combobox", { name: "What this link allows" }).textContent).toBe("Can view");
    fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));
    await flush();
    expect(rows()).toHaveLength(1);
    expect(toastFn.error).toHaveBeenCalledTimes(2);
  });

  it("choosing what a link already allows sends nothing", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }];
    await openDialog();
    await pick(within(rows()[0]).getByRole("combobox", { name: "What this link allows" }), "Can view");
    expect(calls("PATCH")).toEqual([]);
  });

  it("turned off, then back on somewhere else: opening the dialog again shows it working", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a")] }, { ok: true, body: [link("a")] }];
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));
    await flush();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await flush();
    expect(screen.queryByTestId("share-link-off")).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it("an expired link is marked Expired", async () => {
    replies["GET /api/mindmaps/m1/share"] = [{ ok: true, body: [link("a", { expiresAt: "2020-01-01T00:00:00.000Z" }), link("bb")] }];
    await openDialog();
    expect(within(rows()[0]).getByText("Expired")).toBeTruthy();
    expect(within(rows()[1]).queryByText("Expired")).toBeNull();
  });
});
