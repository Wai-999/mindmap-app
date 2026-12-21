import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { toast } from "sonner";
import { useClipboard } from "@/components/editor/keyboard/use-clipboard";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";
import { CLIPBOARD_MIME } from "@/lib/mindmap/clipboard";
import { getChildIds } from "@/lib/mindmap/tree-utils";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, x: number, y: number, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x, y }, data: { label, ...extra }, measured: { width: 120, height: 40 } };
}
const edge = (s: string, t: string): MindmapEdge => ({ id: `e_${s}_${t}`, type: "mindmapEdge", source: s, target: t });
const s = () => useEditorStore.getState();

// A stand-in for the system clipboard as the browser hands it to copy/cut/paste events.
class FakeData {
  store = new Map<string, string>();
  setData(type: string, value: string) {
    this.store.set(type, value);
  }
  getData(type: string) {
    return this.store.get(type) ?? "";
  }
}
function fire(type: "copy" | "cut" | "paste", data: FakeData, target: EventTarget = document.body) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: data });
  target.dispatchEvent(e);
  return e;
}

function Harness() {
  useKeyboardShortcuts("/api/mindmaps/m1");
  useClipboard("/api/mindmaps/m1");
  return null;
}

beforeEach(() => {
  s().loadMindmap({
    id: "m1",
    title: "Map",
    nodes: [node("r", "စာမေးပွဲ Exams", 0, 0), node("a", "Grammar", 260, -50), node("a1", "Particles", 520, -50), node("b", "Essays", 260, 50)],
    edges: [edge("r", "a"), edge("a", "a1"), edge("r", "b")],
    updatedAt: new Date().toISOString(),
  });
  vi.mocked(toast).mockClear();
  render(<Harness />);
});
afterEach(() => cleanup());

describe("copy, cut and paste events", () => {
  it("copy puts the app's own copy and a text outline on the clipboard", () => {
    s().selectNode("a");
    const data = new FakeData();
    expect(fire("copy", data).defaultPrevented).toBe(true);
    expect(data.getData("text/plain")).toBe("- Grammar\n  - Particles");
    expect(JSON.parse(data.getData(CLIPBOARD_MIME)).nodes).toHaveLength(2);
  });

  it("paste with an idea selected puts the copy under it, with an Undo toast", () => {
    s().selectNode("a");
    const data = new FakeData();
    fire("copy", data);
    s().selectNode("b");
    expect(fire("paste", data).defaultPrevented).toBe(true);
    const [copy] = getChildIds(s().edges, "b");
    expect(s().nodes.find((n) => n.id === copy)!.data.label).toBe("Grammar");
    expect(getChildIds(s().edges, copy)).toHaveLength(1);
    expect(vi.mocked(toast).mock.calls[0][0]).toBe("Pasted under “Essays”");
  });

  it("cut removes the branch and leaves it on the clipboard to paste back", () => {
    s().selectNode("a");
    const data = new FakeData();
    fire("cut", data);
    expect(s().nodes.map((n) => n.id)).toEqual(["r", "b"]);
    expect(vi.mocked(toast).mock.calls[0][0]).toBe("2 ideas cut");
    s().selectNode(null);
    fire("paste", data);
    expect(s().nodes.filter((n) => n.data.label === "Grammar")).toHaveLength(1);
  });

  it("if only the text survived on the clipboard, pasting that same text still pastes ideas", () => {
    s().selectNode("a");
    const data = new FakeData();
    fire("copy", data);
    const textOnly = new FakeData();
    textOnly.setData("text/plain", data.getData("text/plain"));
    s().selectNode(null);
    fire("paste", textOnly);
    expect(s().nodes.filter((n) => n.data.label === "Grammar")).toHaveLength(2);
  });

  it("typing boxes keep their own text copy and paste", () => {
    s().selectNode("a");
    const input = document.createElement("input");
    document.body.appendChild(input);
    const data = new FakeData();
    expect(fire("copy", data, input).defaultPrevented).toBe(false);
    expect(data.store.size).toBe(0);
    data.setData(CLIPBOARD_MIME, "{}");
    expect(fire("paste", data, input).defaultPrevented).toBe(false);
    input.remove();
  });

  it("someone else's text isn't read as copied ideas — it becomes a new idea (see paste-foreign tests)", () => {
    const data = new FakeData();
    data.setData("text/plain", "just words");
    data.setData(CLIPBOARD_MIME, "not json");
    expect(fire("paste", data).defaultPrevented).toBe(true);
    expect(s().nodes.map((n) => n.data.label)).toContain("just words");
    expect(s().nodes).toHaveLength(5);
  });

  it("view-only: copy works, cut and paste don't", () => {
    useEditorStore.setState({ readOnly: true });
    s().selectNode("a");
    const data = new FakeData();
    fire("copy", data);
    expect(data.getData(CLIPBOARD_MIME)).not.toBe("");
    expect(fire("cut", new FakeData()).defaultPrevented).toBe(false);
    expect(fire("paste", data).defaultPrevented).toBe(false);
    expect(s().nodes).toHaveLength(4);
  });

  it("Cmd+A selects what's showing; Cmd+D duplicates the whole selection", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", metaKey: true, cancelable: true }));
    expect(s().selectedNodeIds).toEqual(["r", "a", "a1", "b"]);
    s().setSelectedNodeIds(["a", "b"]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "d", code: "KeyD", metaKey: true, cancelable: true }));
    expect(getChildIds(s().edges, "r")).toHaveLength(4);
    expect(s().selectedNodeIds).toHaveLength(2);
  });

  it("Cmd+A works on a Burmese keyboard layout too", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ဆ", code: "KeyA", metaKey: true, cancelable: true }));
    expect(s().selectedNodeIds).toHaveLength(4);
  });
});
