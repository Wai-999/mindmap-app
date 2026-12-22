import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ImportDialog } from "@/components/editor/export/import-dialog";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapEdge, MindmapNode } from "@/types/mindmap";

const { push, toastMock, flushNow } = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  toastMock: { success: vi.fn(), error: vi.fn() },
  flushNow: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/store/autosave", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/autosave")>()),
  flushNow,
}));

// The Import dialog (2b-15): paste or choose a file, see the preview, then open it
// as a new map (the default) or replace this one.

const original: MindmapNode[] = [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "Original" } }];

function setup() {
  render(<ImportDialog open onOpenChange={() => {}} showTrigger={false} />);
  return {
    textarea: screen.getByRole("textbox", { name: "Text to import" }),
    openNew: screen.getByRole("button", { name: "Open as a new map" }),
    replace: screen.getByRole("button", { name: "Replace this map" }),
  };
}

function type(textarea: HTMLElement, text: string) {
  act(() => {
    fireEvent.change(textarea, { target: { value: text } });
  });
}

beforeEach(() => {
  push.mockClear();
  flushNow.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  useEditorStore.getState().loadMindmap({ id: "m", title: "t", nodes: original, edges: [], updatedAt: "2024-01-01T00:00:00.000Z" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ImportDialog (2b-15)", () => {
  it("nothing to import yet: no preview, both choices off", () => {
    const { openNew, replace } = setup();
    expect(screen.getByRole("dialog", { name: "Import" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Preview" })).toBeNull();
    expect((openNew as HTMLButtonElement).disabled).toBe(true);
    expect((replace as HTMLButtonElement).disabled).toBe(true);
  });

  it("pasted text is read as you go: what it is, counts, and a preview with tasks", () => {
    const { textarea, openNew } = setup();
    type(textarea, "၁။ ငွေကြေး Money\n   - [x] လစာ Salary\n   - [ ] Rent\n---");
    expect(screen.getByText("Outline · 3 ideas · 1 line skipped")).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "Preview" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["ငွေကြေး Money", "လစာ Salary", "Rent"]);
    expect(rows.map((r) => r.style.paddingInlineStart)).toEqual(["0px", "14px", "14px"]);
    expect(within(rows[1]).getByLabelText("Done")).toBeTruthy();
    expect(within(rows[2]).getByLabelText("To do")).toBeTruthy();
    expect((openNew as HTMLButtonElement).disabled).toBe(false);
  });

  it("a backup with problems says it will be repaired; more ideas than the preview are counted", () => {
    const { textarea } = setup();
    const nodes = Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: `Idea ${i}` } }));
    const edges = [
      { id: "e1", type: "mindmapEdge", source: "n0", target: "n1" },
      { id: "e2", type: "mindmapEdge", source: "n2", target: "n1" },
      { id: "e3", type: "mindmapEdge", source: "n0", target: "gone" },
    ];
    type(textarea, JSON.stringify({ version: 1, title: "Backup", content: { nodes, edges } }));
    expect(screen.getByText("Backup · 10 ideas · 1 link")).toBeTruthy();
    expect(screen.getByText("2 lines that didn't fit the branches will be repaired.")).toBeTruthy();
    expect(screen.getByText("…and 2 more ideas")).toBeTruthy();
  });

  it("text that can't be imported says why, and nothing can be chosen", () => {
    const { textarea, openNew, replace } = setup();
    type(textarea, "{ not json");
    expect(screen.getByText("That doesn't look like valid JSON.")).toBeTruthy();
    expect((openNew as HTMLButtonElement).disabled).toBe(true);
    expect((replace as HTMLButtonElement).disabled).toBe(true);
  });

  it("Open as a new map creates it with the imported content and goes there; this map is untouched", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "new1" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { textarea, openNew } = setup();
    type(textarea, "- ခရီး Trip\n  - Flights");
    await act(async () => {
      fireEvent.click(openNew);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // This map's last edits are saved before leaving it.
    expect(flushNow).toHaveBeenCalledTimes(1);
    expect(flushNow.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/mindmaps");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string) as { title: string; content: { nodes: MindmapNode[]; edges: MindmapEdge[] } };
    expect(body.title).toBe("ခရီး Trip");
    expect(body.content.nodes.map((n) => n.data.label)).toEqual(["ခရီး Trip", "Flights"]);
    expect(body.content.edges).toHaveLength(1);
    expect(push).toHaveBeenCalledWith("/mindmap/new1");
    expect(toastMock.success).toHaveBeenCalledWith("Opened “ခရီး Trip” as a new map");
    expect(useEditorStore.getState().nodes).toEqual(original);
  });

  it("if the new map can't be made, it says so and nothing changes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { textarea, openNew } = setup();
    type(textarea, "- A");
    await act(async () => {
      fireEvent.click(openNew);
    });
    expect(toastMock.error).toHaveBeenCalledWith("Couldn't create the new map. Please try again.");
    expect(push).not.toHaveBeenCalled();
    expect(useEditorStore.getState().nodes).toEqual(original);
    expect((openNew as HTMLButtonElement).disabled).toBe(false);
  });

  it("Replace this map swaps the content in — one Undo brings the old map back", () => {
    const { textarea, replace } = setup();
    type(textarea, "- One\n  - Two");
    act(() => {
      fireEvent.click(replace);
    });
    expect(useEditorStore.getState().nodes.map((n) => n.data.label)).toEqual(["One", "Two"]);
    expect(toastMock.success).toHaveBeenCalledWith("Imported — your previous canvas is one Undo away.");
    act(() => useEditorStore.getState().undo());
    expect(useEditorStore.getState().nodes).toEqual(original);
  });

  it("a chosen file fills the text and names the new map; typing afterwards goes by the text again", async () => {
    const { textarea } = setup();
    const file = new File(["# Heading idea\n- child"], "My_notes.md", { type: "text/markdown" });
    // jsdom's File has no .text(); a browser's does.
    Object.defineProperty(file, "text", { value: () => Promise.resolve("# Heading idea\n- child") });
    const input = screen.getByLabelText("Choose a file to import") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    expect((textarea as HTMLTextAreaElement).value).toBe("# Heading idea\n- child");
    expect(screen.getByText("My_notes.md")).toBeTruthy();

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "x" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open as a new map" }));
    });
    const title = () => (JSON.parse((fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1].body as string) as { title: string }).title;
    expect(title()).toBe("My notes");
  });

  it("a pasted { … } outline from a .md file is still an outline", async () => {
    const { textarea } = setup();
    const file = new File(["{x}"], "braces.md");
    Object.defineProperty(file, "text", { value: () => Promise.resolve("{placeholder}\n- item") });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Choose a file to import"), { target: { files: [file] } });
    });
    expect(screen.getByText("Outline · 2 ideas")).toBeTruthy();
    // Edited by hand, it's read by what it looks like: JSON-ish text is a backup again,
    // and it's no longer that file's.
    type(textarea, "{placeholder}");
    expect(screen.getByText("That doesn't look like valid JSON.")).toBeTruthy();
    expect(screen.queryByText("braces.md")).toBeNull();
  });

  it("Choose a file… opens the browser's file picker", () => {
    setup();
    const input = screen.getByLabelText("Choose a file to import") as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Choose a file…" }));
    expect(click).toHaveBeenCalledTimes(1);
  });
});
