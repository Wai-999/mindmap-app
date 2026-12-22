import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import { KeyboardShortcutsDialog } from "@/components/editor/toolbar/keyboard-shortcuts-dialog";
import { TooltipProvider } from "@/components/ui/tooltip";

// Sanity coverage for the cheatsheet added alongside arrow-key navigation and
// F2-to-edit (see use-keyboard-shortcuts.ts) — the dialog's own SHORTCUTS list is
// hand-kept in sync with that file rather than generated from it, so at minimum
// this confirms the trigger opens it and the two newest shortcuts are listed.
describe("KeyboardShortcutsDialog", () => {
  afterEach(cleanup);

  function renderDialog() {
    return render(
      <TooltipProvider>
        <KeyboardShortcutsDialog />
      </TooltipProvider>,
    );
  }

  it("stays closed until the trigger button is clicked", () => {
    renderDialog();
    expect(screen.queryByText("Keyboard shortcuts")).not.toBeInTheDocument();
  });

  it("opens on click and lists the arrow-key navigation and rename shortcuts", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));

    expect(screen.getByText("Keyboard shortcuts")).toBeInTheDocument();
    expect(screen.getByText(/Move selection to the nearest idea/i)).toBeInTheDocument();
    expect(screen.getByText(/Rename the selected idea/i)).toBeInTheDocument();
  });

  it("lists Copy style and Paste style (2b-11)", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    expect(screen.getByText(/Copy the selected idea's style \(Ctrl\+Alt\+C on Windows\)/)).toBeInTheDocument();
    expect(screen.getByText(/Paste that style onto the selected ideas/)).toBeInTheDocument();
  });

  it("lists the frame shortcut, and that ⌥-drag leaves a frame's ideas (3-3)", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const row = screen.getByText(/Put a frame around the selected ideas \(Ctrl\+Alt\+G on Windows\)/).closest("li")!;
    expect(row.textContent).toContain("⌥⌘G");
    expect(screen.getByText(/or a frame without its ideas/)).toBeInTheDocument();
  });

  it("lists ⇧⌘↑/↓ for a first or last branch on a main idea (3-4)", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const row = screen.getByText(/On a main idea: add a first or last branch to its list, instead of one growing up or down/).closest("li")!;
    expect(row.textContent).toContain("⇧⌘↑ ↓");
    expect(row.textContent).toContain("(Ctrl on Windows)");
  });
});
