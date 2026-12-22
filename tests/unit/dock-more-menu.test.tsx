import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";

import { FloatingToolbar } from "@/components/editor/toolbar/floating-toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OPEN_SHORTCUTS_EVENT } from "@/components/editor/keyboard/use-keyboard-shortcuts";
import { useEditorStore } from "@/store/editor-store";

// The Import dialog (in More) opens a new map with Next's router.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

function renderDock() {
  return render(
    <ReactFlowProvider>
      <TooltipProvider>
        <FloatingToolbar endpoint="/api/mindmaps/m" />
      </TooltipProvider>
    </ReactFlowProvider>,
  );
}

function openMore() {
  act(() => {
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
  });
}

describe("dock diet (W1.16)", () => {
  beforeEach(() => {
    useEditorStore.getState().loadMindmap({
      id: "m",
      title: "t",
      nodes: [{ id: "a", type: "mindmapNode", position: { x: 0, y: 0 }, data: { label: "a" } }],
      edges: [],
      updatedAt: "2024-01-01T00:00:00.000Z",
    });
  });

  it("has 5 permanent buttons: Undo · Redo | Tidy · Insert | More", () => {
    const { container } = renderDock();
    const dock = container.firstElementChild as HTMLElement;
    expect(within(dock).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Undo",
      "Redo",
      "Tidy layout",
      "Insert",
      "More",
    ]);
  });

  it("Undo/Redo tooltips show their shortcuts", () => {
    renderDock();
    expect(screen.getByRole("button", { name: "Undo" }).title).toBe("Undo (⌘Z)");
    expect(screen.getByRole("button", { name: "Redo" }).title).toBe("Redo (⌘⇧Z)");
  });

  it("More holds Export ▸, Import… and Keyboard shortcuts… (with its ? hint)", () => {
    renderDock();
    openMore();
    const items = screen.getAllByRole("menuitem").map((m) => m.textContent?.trim());
    expect(items).toEqual(["Export", "Import…", "Keyboard shortcuts…?"]);
  });

  it("Export ▸ lists all 8 formats, grouped Image / Document / Backup (2b-15)", () => {
    renderDock();
    openMore();
    act(() => {
      fireEvent.keyDown(screen.getByRole("menuitem", { name: "Export" }), { key: "ArrowRight" });
    });
    const formats = screen
      .getAllByRole("menuitem")
      .map((m) => m.textContent?.trim())
      .filter((t) => t?.startsWith("Export as"));
    expect(formats).toEqual([
      "Export as PNG",
      "Export as SVG",
      "Export as PDF",
      "Export as Word (.docx)",
      "Export as PowerPoint (.pptx)",
      "Export as Markdown",
      "Export as web page (.html)",
      "Export as JSON",
    ]);
    const groups = screen.getAllByRole("group").filter((g) => g.getAttribute("aria-label"));
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Image", "Document", "Backup"]);
    const inGroup = (name: string) =>
      within(groups.find((g) => g.getAttribute("aria-label") === name)!)
        .getAllByRole("menuitem")
        .map((m) => m.textContent?.trim());
    expect(inGroup("Image")).toEqual(["Export as PNG", "Export as SVG", "Export as PDF"]);
    expect(inGroup("Backup")).toEqual(["Export as JSON"]);
    expect(groups.map((g) => g.firstElementChild?.textContent)).toEqual(["Image", "Document", "Backup"]);
  });

  it("Import… opens the import dialog", () => {
    renderDock();
    openMore();
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Import…" })));
    expect(screen.getByRole("dialog", { name: "Import" })).toBeTruthy();
  });

  it("Keyboard shortcuts… opens the shortcuts", () => {
    renderDock();
    openMore();
    act(() => fireEvent.click(screen.getByRole("menuitem", { name: /Keyboard shortcuts/ })));
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
  });

  it('"?" still opens the shortcuts, once', () => {
    renderDock();
    act(() => {
      window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
    });
    expect(screen.getAllByRole("dialog", { name: "Keyboard shortcuts" })).toHaveLength(1);
  });

  it("guests get no dock at all (unchanged)", () => {
    useEditorStore.setState({ readOnly: true });
    const { container } = renderDock();
    expect(container.querySelector("button")).toBeNull();
  });
});
