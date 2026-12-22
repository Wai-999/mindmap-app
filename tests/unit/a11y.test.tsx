import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { ideaAriaLabel, withAriaLabels } from "@/lib/mindmap/aria";
import { motionMs, prefersReducedMotion } from "@/lib/motion";
import { useKeyboardShortcuts } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { NodeInspectorPanel } from "@/components/editor/inspector/node-inspector-panel";
import { MindmapCanvas } from "@/components/editor/mindmap-canvas";
import { useEditorStore } from "@/store/editor-store";
import { useFindStore } from "@/store/find-store";
import type { MindmapNode, MindmapNodeData } from "@/types/mindmap";

// 2b-20: what a screen reader hears for each idea, less motion when asked for, and
// Esc closing the inspector before anything else it would do.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useFindStore.getState().closeFind();
});

const data = (extra: Partial<MindmapNodeData>): MindmapNodeData => ({ label: "", ...extra });
const node = (id: string, extra: Partial<MindmapNodeData> = {}): MindmapNode => ({ id, type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: id, ...extra } });

describe("an idea's spoken label", () => {
  it("its words, on one line, Burmese as written", () => {
    expect(ideaAriaLabel(data({ label: "  ခရီးစဉ်\nအစီအစဉ်   Trip  " }))).toBe("ခရီးစဉ် အစီအစဉ် Trip");
  });

  it("a blank idea still says what it is", () => {
    expect(ideaAriaLabel(data({ label: " \n " }))).toBe("Untitled idea");
    expect(ideaAriaLabel(data({ imageOnly: true }))).toBe("Picture");
    expect(ideaAriaLabel(data({ fileOnly: true }))).toBe("File");
    expect(ideaAriaLabel(data({ label: "plan.pdf", fileOnly: true }))).toBe("plan.pdf");
  });

  it("then what the card shows: icon, sticky, task, note, folded — in that order", () => {
    expect(
      ideaAriaLabel(
        data({ label: "ငွေ Budget", icon: "💰", sticky: true, task: { done: false, priority: "high", dueDate: "2026-12-31" }, note: "x", collapsed: true }),
      ),
    ).toBe("💰 ငွေ Budget, sticky note, task, not done, high priority, due 2026-12-31, has a note, folded");
    expect(ideaAriaLabel(data({ label: "Visa", task: { done: true } }))).toBe("Visa, task, done");
    expect(ideaAriaLabel(data({ label: "Visa", note: "  \n " }))).toBe("Visa");
  });

  it("each idea gets its label and is called an idea, not a node", () => {
    const [a] = withAriaLabels([node("ခရီး", { collapsed: true })]);
    expect(a.ariaLabel).toBe("ခရီး, folded");
    expect(a.domAttributes).toEqual({ "aria-roledescription": "idea" });
    expect(a.data).toEqual({ label: "ခရီး", collapsed: true });
  });

  it("worked out once per idea object: unchanged ideas keep their identity, a changed one is redone", () => {
    const a = node("a");
    const b = node("b");
    const first = withAriaLabels([a, b]);
    const moved = { ...b, position: { x: 50, y: 0 } };
    const second = withAriaLabels([a, moved]);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(first[1]);
    expect(withAriaLabels([a, moved])[1]).toBe(second[1]);
    const renamed = { ...a, data: { ...a.data, label: "ဗီဇာ" } };
    expect(withAriaLabels([renamed])[0].ariaLabel).toBe("ဗီဇာ");
  });
});

describe("less motion when asked for", () => {
  const reduce = (matches: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query === "(prefers-reduced-motion: reduce)", media: query }));

  it("a glide becomes a jump", () => {
    reduce(true);
    expect([prefersReducedMotion(), motionMs(300)]).toEqual([true, 0]);
    reduce(false);
    expect([prefersReducedMotion(), motionMs(300)]).toEqual([false, 300]);
  });

  it("no way to ask (an old web view): motion as usual", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(motionMs(300)).toBe(300);
  });

  it("every camera glide in the app asks first (fitView / setCenter / setViewport / zoom with a duration)", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name)) files.push(path);
      }
    };
    walk(join(process.cwd(), "src"));
    const calls = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/\b(fitView|setCenter|setViewport|zoomIn|zoomOut|zoomTo|fitBounds)\(([^;]*?)\)\s*[;}]/g)]
        .filter((m) => /duration\s*:/.test(m[2]))
        .map((m) => ({ file: file.slice(process.cwd().length + 1), call: m[0] })),
    );
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(calls.filter((c) => !/duration\s*:\s*motionMs\(/.test(c.call))).toEqual([]);
  });
});

describe("Esc closes the inspector first", () => {
  const st = () => useEditorStore.getState();
  const keydown = (init: KeyboardEventInit, target: EventTarget = document.body) => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    act(() => void target.dispatchEvent(e));
    return e;
  };
  function setup({ readOnly = false } = {}) {
    useEditorStore.getState().loadMindmap({
      id: "m1",
      title: "T",
      nodes: [node("ခရီး", { note: "ဗီဇာ" }), node("Visa")],
      edges: [{ id: "e", type: "mindmapEdge", source: "ခရီး", target: "Visa" }],
      updatedAt: new Date().toISOString(),
    });
    useEditorStore.setState({ readOnly });
    act(() => {
      st().selectNode("ခရီး");
      st().setInspectorNode("ခရီး");
    });
    renderHook(() => useKeyboardShortcuts("/api/mindmaps/m1"));
  }

  it("the panel closes and the selection stays; the next Esc lets go of the selection", () => {
    setup();
    keydown({ key: "Escape" });
    expect(st().inspectorNodeId).toBeNull();
    expect(st().selectedNodeIds).toEqual(["ခရီး"]);
    keydown({ key: "Escape" });
    expect(st().selectedNodeIds).toEqual([]);
  });

  it("before focus mode, too", () => {
    setup();
    act(() => st().setFocusedNode("ခရီး"));
    keydown({ key: "Escape" });
    expect([st().inspectorNodeId, st().focusedNodeId]).toEqual([null, "ခရီး"]);
    keydown({ key: "Escape" });
    expect(st().focusedNodeId).toBeNull();
  });

  it("connect mode and Find still come first", () => {
    setup();
    act(() => void st().startConnecting("Visa"));
    expect(st().connectFromId).toBe("Visa");
    keydown({ key: "Escape" });
    expect([st().connectFromId, st().inspectorNodeId]).toEqual([null, "ခရီး"]);
    act(() => useFindStore.setState({ open: true })); // as if the Find bar were open
    keydown({ key: "Escape" });
    expect([useFindStore.getState().open, st().inspectorNodeId]).toEqual([false, "ခရီး"]);
    keydown({ key: "Escape" });
    expect(st().inspectorNodeId).toBeNull();
  });

  it("on a view-only map, where the panel shows the note, Esc closes it too", () => {
    setup({ readOnly: true });
    keydown({ key: "Escape" });
    expect(st().inspectorNodeId).toBeNull();
  });

  it("on a view-only map, Esc also leaves focus mode (it used to stay on)", () => {
    setup({ readOnly: true });
    act(() => st().setFocusedNode("ခရီး"));
    keydown({ key: "Escape" });
    keydown({ key: "Escape" });
    expect([st().inspectorNodeId, st().focusedNodeId]).toEqual([null, null]);
  });

  it("not while typing in a label", () => {
    setup();
    const label = document.createElement("div");
    label.contentEditable = "true";
    Object.defineProperty(label, "isContentEditable", { value: true }); // jsdom has none
    document.body.appendChild(label);
    keydown({ key: "Escape" }, label);
    expect(st().inspectorNodeId).toBe("ခရီး");
    label.remove();
  });

  it("in the note: Esc leaves the box, keeping what was written; the next Esc closes the panel", () => {
    setup();
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    const box = screen.getByPlaceholderText(/Add a note/) as HTMLTextAreaElement;
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "ဗီဇာ လျှောက်ရန် apply" } });
    keydown({ key: "Escape" }, box);
    expect(document.activeElement).not.toBe(box);
    expect(st().nodes.find((n) => n.id === "ခရီး")!.data.note).toBe("ဗီဇာ လျှောက်ရန် apply");
    expect(st().inspectorNodeId).toBe("ခရီး");
    keydown({ key: "Escape" });
    expect(st().inspectorNodeId).toBeNull();
  });

  describe("with focus on an idea or inside it (after clicking ⓘ) — where React Flow would unselect it first", () => {
    beforeAll(() => {
      globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      globalThis.DOMMatrixReadOnly ??= class {
        m22 = 1;
        constructor() {}
      } as unknown as typeof DOMMatrixReadOnly;
    });
    const onCanvas = (opts?: { readOnly?: boolean }) => {
      setup(opts);
      render(
        <ReactFlowProvider>
          <div style={{ width: 800, height: 600 }}>
            <MindmapCanvas endpoint="/api/mindmaps/m1" />
          </div>
        </ReactFlowProvider>,
      );
      const card = document.querySelector('.react-flow__node[data-id="ခရီး"]') as HTMLElement;
      expect(card.classList.contains("selected")).toBe(true);
      return card;
    };

    it("the first Esc closes the panel and the idea stays selected; the next lets go", () => {
      const card = onCanvas();
      const inside = card.querySelector("button") ?? card;
      keydown({ key: "Escape" }, inside);
      expect([st().inspectorNodeId, st().selectedNodeIds]).toEqual([null, ["ခရီး"]]);
      keydown({ key: "Escape" }, card);
      expect(st().selectedNodeIds).toEqual([]);
    });

    it("the same for connect mode, Find and focus mode — each Esc one step", () => {
      const card = onCanvas();
      act(() => {
        st().setFocusedNode("ခရီး");
        useFindStore.setState({ open: true });
        void st().startConnecting("ခရီး");
      });
      const steps: unknown[] = [];
      for (let i = 0; i < 5; i++) {
        keydown({ key: "Escape" }, card);
        steps.push([Boolean(st().connectFromId), useFindStore.getState().open, Boolean(st().inspectorNodeId), Boolean(st().focusedNodeId), st().selectedNodeIds.length]);
      }
      expect(steps).toEqual([
        [false, true, true, true, 1],
        [false, false, true, true, 1],
        [false, false, false, true, 1],
        [false, false, false, false, 1],
        [false, false, false, false, 0],
      ]);
    });

    it("on a view-only map, too", () => {
      const card = onCanvas({ readOnly: true });
      keydown({ key: "Escape" }, card);
      expect([st().inspectorNodeId, st().selectedNodeIds]).toEqual([null, ["ခရီး"]]);
    });

    it("a menu or dialog that's open keeps its Esc; typing in a label keeps its Esc", () => {
      const card = onCanvas();
      const dialog = document.createElement("div");
      dialog.setAttribute("aria-modal", "true");
      document.body.appendChild(dialog);
      keydown({ key: "Escape" }, card);
      expect(st().inspectorNodeId).toBe("ခရီး");
      dialog.remove();
      const label = document.createElement("div");
      Object.defineProperty(label, "isContentEditable", { value: true });
      card.appendChild(label);
      keydown({ key: "Escape" }, label);
      expect(st().inspectorNodeId).toBe("ခရီး");
    });

    it("other keys on the idea leave the panel alone", () => {
      const card = onCanvas();
      keydown({ key: "Shift", shiftKey: true }, card);
      keydown({ key: "e" }, card);
      expect(st().inspectorNodeId).toBe("ခရီး");
    });

    it("only Esc on an idea is caught early: elsewhere it travels on as usual", () => {
      onCanvas();
      const later = vi.fn();
      document.addEventListener("keydown", later);
      try {
        keydown({ key: "Escape" });
        expect([st().inspectorNodeId, later.mock.calls.length]).toEqual([null, 1]);
      } finally {
        document.removeEventListener("keydown", later);
      }
    });

    it("nothing to step out of: Esc lets go of the idea as before", () => {
      const card = onCanvas();
      act(() => st().setInspectorNode(null));
      keydown({ key: "Escape" }, card);
      expect(st().selectedNodeIds).toEqual([]);
    });
  });

  it("Esc while composing (an input method) is left to the input method", () => {
    setup();
    render(<NodeInspectorPanel endpoint="/api/mindmaps/m1" />);
    const box = screen.getByPlaceholderText(/Add a note/) as HTMLTextAreaElement;
    act(() => box.focus());
    keydown({ key: "Escape", isComposing: true }, box);
    expect(document.activeElement).toBe(box);
  });
});
