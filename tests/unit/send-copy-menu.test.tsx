import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// 3w-3: on the desktop app, Share sends a copy (a share link there would point at this
// computer's private server); on the web, it makes links.

const run = vi.hoisted(() => ({ pdf: vi.fn(), png: vi.fn(), svg: vi.fn(), webPage: vi.fn(), json: vi.fn(), docx: vi.fn(), pptx: vi.fn(), markdown: vi.fn() }));
vi.mock("@/components/editor/export/export-menu", () => ({ useExportActions: () => run }));
vi.mock("@/components/editor/share/share-dialog", () => ({ ShareDialog: () => <button>Share (links)</button> }));
vi.mock("@/components/editor/presentation/present-button", () => ({ PresentButton: () => null }));
vi.mock("@/components/editor/versions/version-history-panel", () => ({ VersionHistoryPanel: () => null }));
vi.mock("@/components/editor/collab/presence-avatars", () => ({ PresenceAvatars: () => null }));

const { SendCopyMenu } = await import("@/components/editor/share/send-copy-menu");
const { EditorHeader } = await import("@/components/editor/editor-header");
const { useEditorStore } = await import("@/store/editor-store");

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});
afterEach(() => cleanup());

async function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Share" }), { key: "Enter" });
  for (let i = 0; i < 4; i++) await act(async () => {});
}

describe("SendCopyMenu", () => {
  it("offers a PDF, a picture, a web page and a Mindmap file — each saves that copy", async () => {
    render(<SendCopyMenu endpoint="/api/mindmaps/m1" />);
    await openMenu();
    expect(screen.getByText("Send a copy")).toBeTruthy();
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      "PDF — to read or print",
      "Picture (PNG)",
      "Web page — opens in any browser",
      "Mindmap file (JSON) — to import",
    ]);
    const order = [run.pdf, run.png, run.webPage, run.json];
    for (let i = 0; i < items.length; i++) {
      if (i > 0) await openMenu();
      fireEvent.click(screen.getAllByRole("menuitem")[i]);
      expect(order[i]).toHaveBeenCalledTimes(1);
    }
    expect(run.svg).not.toHaveBeenCalled();
  });
});

describe("EditorHeader's Share", () => {
  const header = (localOnly?: boolean) => {
    useEditorStore.setState({ mindmapId: "m1", title: "ခရီး Trip" });
    render(<EditorHeader viewMode="canvas" onToggleViewMode={() => {}} localOnly={localOnly} />);
  };

  it("on the web: share links", () => {
    header();
    expect(screen.getByRole("button", { name: "Share (links)" })).toBeTruthy();
  });

  it("on the desktop app: send a copy", async () => {
    header(true);
    expect(screen.queryByRole("button", { name: "Share (links)" })).toBeNull();
    await openMenu();
    expect(screen.getByText("Send a copy")).toBeTruthy();
  });
});
