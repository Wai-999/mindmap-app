import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, screen, waitFor, act } from "@testing-library/react";

// 3z on the three ways Burmese text arrives: into a label being typed, onto the canvas,
// into Import. Google's real detector and converter throughout.
type ToastAction = { label: string; onClick: () => void };
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { EditableLabel } from "@/components/editor/nodes/editable-label";
import { convertArrivedIdeas, replaceInSavedLabel } from "@/components/editor/zawgyi-ideas";
import { pasteForeign } from "@/components/editor/keyboard/use-clipboard";
import { ImportDialog } from "@/components/editor/export/import-dialog";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapNode } from "@/types/mindmap";

const ZG = "ေက်ာ္ေဇာ္ ခရီးသြားမယ္";
const UNI = "ကျော်ဇော် ခရီးသွားမယ်";
const ZG_BEACH = "ကမ္းေျခ";
const UNI_BEACH = "ကမ်းခြေ";

const s = () => useEditorStore.getState();
const node = (id: string, label: string, x = 0): MindmapNode => ({
  id,
  type: "mindmapNode",
  position: { x, y: 0 },
  data: { label },
  measured: { width: 120, height: 40 },
});
const labelOf = (id: string) => s().nodes.find((n) => n.id === id)?.data.label;
const converted = () => toastMock.mock.calls.filter(([message]) => message === "Converted from Zawgyi");
const undoFromToast = () => (converted().at(-1)![1] as { action: ToastAction }).action;

beforeEach(() => {
  toastMock.mockClear();
  s().loadMindmap({ id: "m1", title: "Trip", nodes: [node("r", "ခရီး Trip")], edges: [], updatedAt: new Date().toISOString() });
});
afterEach(cleanup);

describe("typing a label: pasted Zawgyi", () => {
  function openLabel(onReplaceSaved = vi.fn(() => true)) {
    const onCommit = vi.fn();
    const onTextChange = vi.fn();
    const view = render(<EditableLabel initialText="" onCommit={onCommit} onTextChange={onTextChange} onReplaceSaved={onReplaceSaved} />);
    const el = view.getByRole("textbox");
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const paste = (text: string) => fireEvent.paste(el, { clipboardData: { getData: (t: string) => (t === "text/plain" ? text : "") } });
    return { el, view, onCommit, onTextChange, onReplaceSaved, paste };
  }

  it("lands at once as it came, then reads Unicode — with 'Converted from Zawgyi · Undo'", async () => {
    const { el, onCommit, onTextChange, paste } = openLabel();
    paste(ZG);
    expect(el.textContent).toBe(ZG);
    await waitFor(() => expect(el.textContent).toBe(UNI));
    expect(onTextChange).toHaveBeenLastCalledWith(UNI); // the idea sizes itself to what it now says
    expect(undoFromToast().label).toBe("Undo");
    fireEvent.blur(el);
    expect(onCommit).toHaveBeenLastCalledWith(UNI);
  });

  it("Undo while still typing: exactly what was pasted", async () => {
    const { el, paste } = openLabel();
    paste(ZG);
    await waitFor(() => expect(el.textContent).toBe(UNI));
    act(() => undoFromToast().onClick());
    expect(el.textContent).toBe(ZG);
  });

  it("Unicode, or English: untouched, nothing said", async () => {
    const { el, paste } = openLabel();
    paste(`${UNI} Kyaw`);
    await new Promise((r) => setTimeout(r, 50));
    expect(el.textContent).toBe(`${UNI} Kyaw`);
    expect(converted()).toHaveLength(0);
  });

  it("lines: only the Zawgyi ones change", async () => {
    const { el, paste } = openLabel();
    paste(`${ZG}\n${UNI_BEACH}\n${ZG_BEACH}`);
    await waitFor(() => expect(el.innerHTML).toBe(`${UNI}<br>${UNI_BEACH}<br>${UNI_BEACH}`));
  });

  it("typed into before it was converted: left as the person has it", async () => {
    const { el, paste } = openLabel();
    paste(ZG);
    (el.firstChild as Text).data = `${ZG}!`;
    await new Promise((r) => setTimeout(r, 50));
    expect(el.textContent).toBe(`${ZG}!`);
    expect(converted()).toHaveLength(0);
  });

  it("deleted before it was converted: nothing said", async () => {
    const { el, paste } = openLabel();
    paste(ZG);
    el.firstChild!.remove();
    await new Promise((r) => setTimeout(r, 50));
    expect(converted()).toHaveLength(0);
  });

  it("closed before it was converted: converted in the saved label, and Undo there too", async () => {
    const { view, paste, onReplaceSaved } = openLabel();
    paste(ZG);
    view.unmount();
    await waitFor(() => expect(onReplaceSaved).toHaveBeenCalledWith(ZG, UNI));
    undoFromToast().onClick();
    expect(onReplaceSaved).toHaveBeenLastCalledWith(UNI, ZG);
  });

  it("closed, and the saved label no longer has it: nothing said", async () => {
    const { view, paste } = openLabel(vi.fn(() => false));
    paste(ZG);
    view.unmount();
    await new Promise((r) => setTimeout(r, 50));
    expect(converted()).toHaveLength(0);
  });
});

describe("in a saved label (the label was closed before the paste was converted)", () => {
  it("swaps the pasted text where it sits; the label was saved trimmed", () => {
    act(() => s().updateNodeLabel("r", `Trip: ${ZG}`));
    expect(replaceInSavedLabel("r", ` ${ZG} `, ` ${UNI} `)).toBe(true);
    expect(labelOf("r")).toBe(`Trip: ${UNI}`);
  });

  it("text with $& or $1 in it comes back exactly", () => {
    act(() => s().updateNodeLabel("r", `ဈေး ${UNI}`));
    expect(replaceInSavedLabel("r", UNI, "ေစ်း $& $1 $$")).toBe(true);
    expect(labelOf("r")).toBe("ဈေး ေစ်း $& $1 $$");
  });

  it("no longer there (edited, gone, or the map is view-only): false, nothing changed", () => {
    expect(replaceInSavedLabel("r", ZG, UNI)).toBe(false);
    expect(replaceInSavedLabel("gone", ZG, UNI)).toBe(false);
    act(() => s().updateNodeLabel("r", ZG));
    act(() => useEditorStore.setState({ readOnly: true }));
    expect(replaceInSavedLabel("r", ZG, UNI)).toBe(false);
    act(() => useEditorStore.setState({ readOnly: false }));
    expect(labelOf("r")).toBe(ZG);
  });
});

describe("onto the canvas", () => {
  beforeEach(() => {
    act(() => s().pasteNodes({ app: "mindmap", v: 1, mapId: null, nodes: [node("p1", ZG, 300), node("p2", "Hotel", 600), node("p3", ZG_BEACH, 900)], edges: [], files: [] }));
  });
  const arrived = () => s().nodes.filter((n) => n.id !== "r").map((n) => n.id);

  it("arrived ideas in Zawgyi become Unicode, as one step to undo", async () => {
    const ids = arrived();
    expect(await convertArrivedIdeas(ids)).toBe(2);
    expect(ids.map(labelOf)).toEqual([UNI, "Hotel", UNI_BEACH]);
    act(() => s().undo());
    expect(ids.map(labelOf)).toEqual([ZG, "Hotel", ZG_BEACH]);
  });

  it("the toast's Undo: exactly what arrived — but an idea edited since keeps the edit", async () => {
    const ids = arrived();
    await convertArrivedIdeas(ids);
    act(() => s().updateNodeLabel(ids[2], "Beach day"));
    act(() => undoFromToast().onClick());
    expect(ids.map(labelOf)).toEqual([ZG, "Hotel", "Beach day"]);
  });

  it("an idea edited while it was being checked keeps the edit", async () => {
    const ids = arrived();
    const done = convertArrivedIdeas(ids);
    act(() => s().updateNodeLabel(ids[0], "ကျော်ဇော် typed"));
    await done;
    expect(ids.map(labelOf)).toEqual(["ကျော်ဇော် typed", "Hotel", UNI_BEACH]);
  });

  it("nothing in Zawgyi: nothing changed, nothing said, nothing added to Undo", async () => {
    const ids = arrived();
    await convertArrivedIdeas(ids);
    toastMock.mockClear();
    const before = s().nodes;
    expect(await convertArrivedIdeas(ids)).toBe(0); // now Unicode
    expect(s().nodes).toBe(before);
    expect(converted()).toHaveLength(0);
  });

  it("a view-only map: nothing changes", async () => {
    act(() => useEditorStore.setState({ readOnly: true }));
    expect(await convertArrivedIdeas(arrived())).toBe(0);
    act(() => useEditorStore.setState({ readOnly: false }));
  });

  it("pasting text from outside: the ideas arrive, then read Unicode", async () => {
    const before = new Set(s().nodes.map((n) => n.id));
    vi.stubGlobal("fetch", vi.fn());
    expect(pasteForeign("/api/mindmaps/m1", { getData: (t) => (t === "text/plain" ? `${ZG}\n${ZG_BEACH}` : "") })).toBe(true);
    const pasted = () => s().nodes.filter((n) => !before.has(n.id)).map((n) => n.data.label).sort();
    expect(pasted()).toEqual([ZG, ZG_BEACH].sort());
    await waitFor(() => expect(pasted()).toEqual([UNI, UNI_BEACH].sort()));
    vi.unstubAllGlobals();
  });
});

describe("Import", () => {
  const box = () => screen.getByLabelText("Text to import") as HTMLTextAreaElement;
  const pasteInto = (text: string) => {
    fireEvent.paste(box());
    fireEvent.change(box(), { target: { value: text } });
  };
  beforeEach(() => {
    render(<ImportDialog open onOpenChange={() => {}} showTrigger={false} />);
  });

  it("pasted in Zawgyi: converted before anything is made, with Undo", async () => {
    pasteInto(`- ${ZG}\n  - ${ZG_BEACH}`);
    await waitFor(() => expect(box().value).toBe(`- ${UNI}\n  - ${UNI_BEACH}`));
    expect(screen.getByText(/Converted from Zawgyi/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(box().value).toBe(`- ${ZG}\n  - ${ZG_BEACH}`);
    expect(screen.queryByText(/Converted from Zawgyi/)).toBeNull();
  });

  it("edited after converting: no Undo offered (it would throw the edit away)", async () => {
    pasteInto(`- ${ZG}`);
    await waitFor(() => expect(box().value).toBe(`- ${UNI}`));
    fireEvent.change(box(), { target: { value: `- ${UNI}\n- Hotel` } });
    expect(screen.queryByText(/Converted from Zawgyi/)).toBeNull();
  });

  it("changed while it was being checked: the change stays", async () => {
    pasteInto(`- ${ZG}`);
    fireEvent.change(box(), { target: { value: "- Hotel" } });
    await new Promise((r) => setTimeout(r, 50));
    expect(box().value).toBe("- Hotel");
    expect(screen.queryByText(/Converted from Zawgyi/)).toBeNull();
  });

  it("typed rather than pasted: left alone", async () => {
    fireEvent.change(box(), { target: { value: `- ${ZG}` } });
    await new Promise((r) => setTimeout(r, 50));
    expect(box().value).toBe(`- ${ZG}`);
  });

  it("a file in Zawgyi: converted too", async () => {
    const content = `# ${ZG}\n- ${ZG_BEACH}`;
    // jsdom's File has no text(); a browser's does.
    const file = Object.assign(new File([content], "trip.md", { type: "text/markdown" }), { text: async () => content });
    fireEvent.change(screen.getByLabelText("Choose a file to import"), { target: { files: [file] } });
    await waitFor(() => expect(box().value).toBe(`# ${UNI}\n- ${UNI_BEACH}`));
  });

  it("Unicode pasted: untouched, nothing said", async () => {
    pasteInto(`- ${UNI}`);
    await new Promise((r) => setTimeout(r, 50));
    expect(box().value).toBe(`- ${UNI}`);
    expect(screen.queryByText(/Converted from Zawgyi/)).toBeNull();
  });
});
