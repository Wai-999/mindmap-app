import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";

import { useFetchAttachments } from "@/components/editor/use-attachments";
import { useEditorStore } from "@/store/editor-store";
import type { AttachmentRecord, MindmapNode } from "@/types/mindmap";

// 3w-2: an image or file idea that arrives without its record (a collaborator's, live
// through the room) gets the attachments list fetched again.

const node = (id: string, data: Partial<MindmapNode["data"]> = {}): MindmapNode =>
  ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id, ...data } }) as MindmapNode;
const record = (nodeId: string, id = `att-${nodeId}`): AttachmentRecord => ({ id, nodeId, name: "ပုံ.png", url: "/stored", size: 1, mimeType: "image/png" });

let serverList: AttachmentRecord[] = [];
const fetchMock = vi.fn(async (...args: unknown[]) => (void args, { ok: true, json: async () => ({ attachments: serverList }) }));

async function settle() {
  // Lets the fetch's promise chain run.
  for (let i = 0; i < 5; i++) await act(async () => {});
}
async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}
const setNodes = (nodes: MindmapNode[]) => act(() => useEditorStore.setState({ nodes }));
const shown = () => useEditorStore.getState().attachments.map((a) => a.id).sort();

beforeEach(() => {
  vi.useFakeTimers();
  serverList = [];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  useEditorStore.setState({ nodes: [node("root")], attachments: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useFetchAttachments", () => {
  it("fetches the list once on opening, with download links for this endpoint", async () => {
    serverList = [record("img")];
    useEditorStore.setState({ nodes: [node("img", { imageOnly: true })] });
    renderHook(() => useFetchAttachments("/api/shared/tok", "m1"));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/shared/tok/attachments");
    expect(useEditorStore.getState().attachments[0].url).toBe("/api/shared/tok/attachments/att-img");
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1); // nothing missing: never asked again
  });

  it("a collaborator's new image idea: the list is fetched again shortly after, and its image shows", async () => {
    renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    await settle();
    serverList = [record("theirs")];
    setNodes([node("root"), node("theirs", { imageOnly: true })]);
    await wait(799);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual(["att-theirs"]);
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("an upload still on its way: asked again later, a few times at most, then given up", async () => {
    renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    await settle();
    setNodes([node("root"), node("file", { fileOnly: true })]);
    await wait(800);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wait(3000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await wait(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await wait(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(shown()).toEqual([]);
  });

  it("the second try finds it", async () => {
    renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    await settle();
    setNodes([node("root"), node("img", { imageOnly: true })]);
    await wait(800);
    serverList = [record("img")];
    await wait(3000);
    expect(shown()).toEqual(["att-img"]);
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("not before the first list has arrived (every image looks missing until then)", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)) as never);
    useEditorStore.setState({ nodes: [node("img", { imageOnly: true })] });
    renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    setNodes([node("img", { imageOnly: true }), node("img2", { imageOnly: true })]);
    await wait(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFirst({ ok: true, json: async () => ({ attachments: [record("img"), record("img2")] }) });
    await settle();
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(["att-img", "att-img2"]);
  });

  it("a record this tab added meanwhile (its own upload) isn't dropped by a list fetched before it", async () => {
    renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    await settle();
    serverList = [record("theirs")];
    setNodes([node("root"), node("theirs", { imageOnly: true }), node("mine", { imageOnly: true })]);
    act(() => useEditorStore.getState().addAttachment(record("mine")));
    await wait(800);
    expect(shown()).toEqual(["att-mine", "att-theirs"]);
  });

  it("a list arriving after leaving the map isn't applied (it's the old map's)", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)) as never);
    const { unmount } = renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    unmount();
    act(() => useEditorStore.setState({ attachments: [record("next-map")] }));
    resolveFirst({ ok: true, json: async () => ({ attachments: [record("old-map")] }) });
    await settle();
    expect(shown()).toEqual(["att-next-map"]);
  });

  it("leaving the map stops it", async () => {
    const { unmount } = renderHook(() => useFetchAttachments("/api/mindmaps/m1", "m1"));
    await settle();
    setNodes([node("root"), node("img", { imageOnly: true })]);
    unmount();
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
