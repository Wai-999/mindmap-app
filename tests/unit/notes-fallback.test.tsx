import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { NoteMarkdown } from "@/components/editor/note/note-markdown";

// The formatter is loaded on demand. If it ever fails (a chunk that won't load in an
// old cached window, a plugin error), the note must still be readable.
vi.mock("@/components/editor/note/note-markdown-view", () => ({
  default: () => {
    throw new Error("formatter failed");
  },
}));

afterEach(() => cleanup());

describe("a note when the formatter fails", () => {
  it("still shows as plain text", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<NoteMarkdown text={"ဝယ်လိုအား **Demand**\n$$MR = MC$$"} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector("[data-note-markdown] p.whitespace-pre-wrap")?.textContent).toBe(
      "ဝယ်လိုအား **Demand**\n$$MR = MC$$",
    );
    quiet.mockRestore();
  });
});
