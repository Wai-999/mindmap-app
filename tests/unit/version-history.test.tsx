import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

import { changesSinceVersion, groupVersionsByDay, versionOutline } from "@/lib/mindmap/version-preview";
import { VersionHistoryPanel } from "@/components/editor/versions/version-history-panel";
import { useEditorStore } from "@/store/editor-store";
import type { MindmapContent, MindmapNode } from "@/types/mindmap";

function node(id: string, label: string, extra: Partial<MindmapNode["data"]> = {}): MindmapNode {
  return { id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label, ...extra } };
}
function edge(source: string, target: string) {
  return { id: `e_${source}_${target}`, type: "mindmapEdge" as const, source, target };
}

describe("groupVersionsByDay", () => {
  it("Today / Yesterday / dates, newest first, in local time", () => {
    const now = new Date(2026, 11, 20, 15, 0);
    const at = (d: number, h: number) => ({ id: `${d}-${h}`, createdAt: new Date(2026, 11, d, h).toISOString() });
    const groups = groupVersionsByDay([at(18, 9), at(20, 9), at(19, 23), at(20, 14), at(18, 20)], now, "en-GB");
    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday", "Fri 18 Dec"]);
    expect(groups[0].items.map((v) => v.id)).toEqual(["20-14", "20-9"]);
    expect(groups[2].items.map((v) => v.id)).toEqual(["18-20", "18-9"]);
  });

  it("adds the year for an earlier year", () => {
    const groups = groupVersionsByDay([{ createdAt: new Date(2025, 0, 3, 10).toISOString() }], new Date(2026, 11, 20), "en-GB");
    expect(groups[0].label).toMatch(/3 Jan.*2025/);
  });
});

describe("changesSinceVersion", () => {
  it("counts ideas added, removed and renamed since the version", () => {
    const version: MindmapContent = { nodes: [node("r", "Plan"), node("a", "ကျောင်း"), node("b", "Old")], edges: [] };
    const now: MindmapContent = { nodes: [node("r", "Plan"), node("a", "ကျောင်းစာ"), node("c", "New"), node("d", "Newer")], edges: [] };
    expect(changesSinceVersion(now, version)).toEqual({ added: 2, removed: 1, renamed: 1 });
  });

  it("the same text in another Unicode form isn't a rename", () => {
    const composed = "é";
    const decomposed = "e\u0301";
    expect(changesSinceVersion({ nodes: [node("a", composed)], edges: [] }, { nodes: [node("a", decomposed)], edges: [] }).renamed).toBe(0);
  });
});

describe("versionOutline", () => {
  it("indents by depth in map order and names empty image/file nodes", () => {
    const content: MindmapContent = {
      nodes: [node("r", "Plan"), node("a", "Step 1"), node("img", "", { imageOnly: true }), node("f", "", { fileOnly: true }), node("x", "")],
      edges: [edge("r", "a"), edge("a", "img"), edge("r", "f")],
    };
    expect(versionOutline(content).map((l) => `${l.depth}:${l.label}`)).toEqual(["0:Plan", "1:Step 1", "2:Image", "1:File", "0:Untitled"]);
  });
});

describe("VersionHistoryPanel", () => {
  const versionContent: MindmapContent = { nodes: [node("root", "Main"), node("a", "Old idea")], edges: [edge("root", "a")] };

  beforeEach(() => {
    useEditorStore.getState().loadMindmap({
      id: "m1",
      title: "ငွေကြေး Plan v2",
      nodes: [node("root", "Main"), node("b", "Brand new")],
      edges: [edge("root", "b")],
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
    const today = new Date();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/versions")) {
          return { ok: true, json: async () => ({ versions: [{ id: "v1", title: "ငွေကြေး Plan", createdAt: today.toISOString() }] }) };
        }
        return { ok: true, json: async () => ({ id: "v1", title: "ငွေကြေး Plan", createdAt: today.toISOString(), content: versionContent }) };
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  async function openPanel() {
    render(<VersionHistoryPanel mindmapId="m1" />);
    fireEvent.click(screen.getByRole("button", { name: "Version history" }));
    return screen.findByRole("region", { name: "Today" });
  }

  it("lists versions under Today with their stored title", async () => {
    const today = await openPanel();
    expect(within(today).getByText("ငွေကြေး Plan")).toBeTruthy();
  });

  it("Preview shows what changed and the version's outline; Restore brings back canvas and title", async () => {
    await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect((await screen.findByTestId("version-changes")).textContent).toBe("Since then: 1 added · 1 removed · 0 renamed");
    const outline = screen.getByRole("list", { name: "Ideas in this version" });
    expect(within(outline).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Main", "Old idea"]);
    expect(screen.getByText("ငွေကြေး Plan", { exact: false })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
    const state = useEditorStore.getState();
    expect(state.nodes.map((n) => n.data.label)).toEqual(["Main", "Old idea"]);
    expect(state.title).toBe("ငွေကြေး Plan");
    // One Undo brings back both the canvas and the title.
    state.undo();
    expect(useEditorStore.getState().nodes.map((n) => n.data.label)).toEqual(["Main", "Brand new"]);
    expect(useEditorStore.getState().title).toBe("ငွေကြေး Plan v2");
  });

  it("Back returns to the list without restoring", async () => {
    await openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByTestId("version-changes");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("region", { name: "Today" })).toBeTruthy();
    expect(useEditorStore.getState().nodes.map((n) => n.data.label)).toEqual(["Main", "Brand new"]);
  });
});
