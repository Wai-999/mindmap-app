import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { toast } from "sonner";
import { useClipboard, pasteForeign } from "@/components/editor/keyboard/use-clipboard";
import { placeFilesOnCanvas, uploadToNode, MAX_UPLOAD_BYTES } from "@/components/editor/use-upload-files";
import { useEditorStore } from "@/store/editor-store";
import { clearLastCanvasPoint, setLastCanvasPoint } from "@/lib/mindmap/canvas-cursor";
import { getChildIds, getParentId } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const node = (id: string, label: string, x: number, y: number, extra: Partial<MindmapNode["data"]> = {}): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x, y },
  data: { label, ...extra },
  measured: { width: 120, height: 40 },
});
const edge = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const s = () => useEditorStore.getState();

class FakeData {
  store = new Map<string, string>();
  files: File[] = [];
  get types() {
    return [...this.store.keys(), ...(this.files.length ? ["Files"] : [])];
  }
  setData(type: string, value: string) {
    this.store.set(type, value);
  }
  getData(type: string) {
    return this.store.get(type) ?? "";
  }
}
function paste(data: FakeData, target: EventTarget = document.body) {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: data });
  target.dispatchEvent(e);
  return e;
}
const text = (t: string, html = "") => {
  const d = new FakeData();
  d.setData("text/plain", t);
  if (html) d.setData("text/html", html);
  return d;
};

function Harness() {
  useClipboard("/api/mindmaps/m1");
  return null;
}

const fetchMock = vi.fn();
beforeEach(() => {
  s().loadMindmap({
    id: "m1",
    title: "Map",
    nodes: [node("r", "စာမေးပွဲ Exams", 0, 0), node("a", "Grammar", 260, -50, { color: "#10b981" }), node("note", "Sticky", 600, 300, { sticky: true })],
    edges: [edge("r", "a")],
    updatedAt: new Date().toISOString(),
  });
  clearLastCanvasPoint();
  vi.mocked(toast).mockClear();
  vi.mocked(toast.error).mockClear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  render(<Harness />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pasting from other apps", () => {
  it("an outline with an idea selected becomes its children, coloured like its branch", () => {
    s().selectNode("a");
    expect(paste(text("- Particles\n  - ကို\n- Verbs")).defaultPrevented).toBe(true);
    const kids = getChildIds(s().edges, "a").map((id) => s().nodes.find((n) => n.id === id)!);
    expect(kids.map((n) => n.data.label)).toEqual(["Particles", "Verbs"]);
    expect(getChildIds(s().edges, kids[0].id)).toHaveLength(1);
    expect(kids.map((n) => n.data.color)).toEqual(["#10b981", "#10b981"]);
  });

  it("with nothing (or a sticky note) selected, new main ideas", () => {
    s().selectNode("note");
    paste(text("Budget"));
    const added = s().nodes.find((n) => n.data.label === "Budget")!;
    expect(getParentId(s().edges, added.id)).toBeNull();
    expect(s().selectedNodeIds).toEqual([added.id]);
    // No pointer yet: below everything (the sticky's bottom is y=340), left-aligned —
    // not on top of the main idea at the map's origin.
    expect(added.position.x).toBe(0);
    expect(added.position.y).toBeGreaterThanOrEqual(340 + 100);
  });

  it("with the pointer on the canvas, centred on it", () => {
    setLastCanvasPoint({ x: 900, y: -400 });
    paste(text("Budget"));
    const added = s().nodes.find((n) => n.data.label === "Budget")!;
    expect(Math.abs(added.position.x + 60 - 900)).toBeLessThan(80);
    expect(Math.abs(added.position.y + 20 - -400)).toBeLessThan(40);
  });

  it("a link becomes an idea keeping the address in its note; nothing is fetched", () => {
    paste(text("https://www.bbc.com/burmese"));
    const added = s().nodes.find((n) => n.data.label === "bbc.com/burmese")!;
    expect(added.data.note).toBe("[https://www.bbc.com/burmese](https://www.bbc.com/burmese)");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says when some lines couldn't become ideas; one Undo removes the whole paste", () => {
    paste(text("- A\n---\n- B"));
    expect(vi.mocked(toast).mock.calls.at(-1)![0]).toBe("1 line couldn't become an idea");
    expect(s().nodes).toHaveLength(5);
    s().undo();
    expect(s().nodes).toHaveLength(3);
  });

  it("left alone in text boxes, on view-only maps, and when there's nothing usable", () => {
    const input = document.createElement("textarea");
    document.body.appendChild(input);
    expect(paste(text("typed text"), input).defaultPrevented).toBe(false);
    input.remove();
    useEditorStore.setState({ readOnly: true });
    expect(paste(text("idea")).defaultPrevented).toBe(false);
    useEditorStore.setState({ readOnly: false });
    expect(paste(text("   ")).defaultPrevented).toBe(false);
    expect(s().nodes).toHaveLength(3);
  });

  it("a dropped outline lands at the drop point as main ideas, even with an idea selected", () => {
    s().selectNode("a");
    const d = text("Trip\n\tFlights");
    act(() => void pasteForeign("/api/mindmaps/m1", d as unknown as DataTransfer, { x: 1000, y: 800 }));
    const trip = s().nodes.find((n) => n.data.label === "Trip")!;
    expect(getParentId(s().edges, trip.id)).toBeNull();
    expect(Math.abs(trip.position.x - 1000)).toBeLessThan(300);
    expect(Math.abs(trip.position.y - 800)).toBeLessThan(100);
  });
});

describe("files", () => {
  const ok = (id: string) => ({ ok: true, json: async () => ({ attachment: { id, nodeId: "x", name: "p.png", url: "/owner/path", size: 3, mimeType: "image/png" } }) });

  it("a pasted screenshot becomes a picture card, shown once its upload lands", async () => {
    fetchMock.mockResolvedValueOnce(ok("att1"));
    const d = new FakeData();
    d.files = [new File([new Uint8Array([1, 2, 3])], "shot.png", { type: "image/png" })];
    expect(paste(d).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(s().attachments).toHaveLength(1));
    const card = s().nodes.find((n) => n.data.label === "shot.png")!;
    expect(card.data.imageOnly).toBe(true);
    expect(s().attachments[0]).toMatchObject({ id: "att1", url: "/api/mindmaps/m1/attachments/att1" });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/mindmaps/m1/attachments");
  });

  it("several files land as a grid; a failed upload takes its empty card away and says so", async () => {
    fetchMock.mockResolvedValueOnce(ok("att1")).mockResolvedValueOnce({ ok: false, status: 500 });
    const files = ["a.pdf", "b.pdf"].map((n) => new File(["x"], n, { type: "application/pdf" }));
    await placeFilesOnCanvas("/api/mindmaps/m1", files, { x: 100, y: 100 });
    expect(s().nodes.filter((n) => n.data.fileOnly).map((n) => n.data.label)).toEqual(["a.pdf"]);
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(`Couldn't upload "b.pdf".`);
  });

  it("a file over 10MB is refused before uploading", async () => {
    const big = new File(["x"], "huge.mov", { type: "video/quicktime" });
    Object.defineProperty(big, "size", { value: MAX_UPLOAD_BYTES + 1 });
    await placeFilesOnCanvas("/api/mindmaps/m1", [big], { x: 0, y: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(s().nodes.some((n) => n.data.label === "huge.mov")).toBe(false);
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(`"huge.mov" is too large (max 10MB).`);
  });

  it("attaching to an idea says when it fails (it used to fail silently)", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await uploadToNode("/api/mindmaps/m1", "a", new File(["x"], "n.txt"))).toBeNull();
    expect(vi.mocked(toast.error)).toHaveBeenCalledWith(`Couldn't upload "n.txt".`);
  });
});
